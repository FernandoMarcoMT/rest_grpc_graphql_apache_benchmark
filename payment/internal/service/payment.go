package service

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"time"

	"payment/internal/db"
	"payment/pb"

	"github.com/google/uuid"
	"github.com/segmentio/kafka-go"
	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials/insecure"
	"gorm.io/gorm"
)

type PaymentService struct {
	db              *gorm.DB
	scenario        string
	notifUrl        string
	kafkaWriter     *kafka.Writer
	notifGrpcClient pb.NotificationServiceClient
}

func NewPaymentService(db *gorm.DB, scenario, notifUrl, kafkaBrokers string) *PaymentService {
	var writer *kafka.Writer
	if scenario == "REST_KAFKA" || scenario == "GRAPHQL_KAFKA" || scenario == "GRPC_KAFKA" {
		writer = &kafka.Writer{
			Addr:         kafka.TCP(kafkaBrokers),
			Topic:        "payment.completed",
			Balancer:     &kafka.LeastBytes{},
			WriteTimeout: 30 * time.Second,
			RequiredAcks: kafka.RequireOne,
			BatchSize:    100,
			BatchTimeout: 10 * time.Millisecond,
			AllowAutoTopicCreation: true,
		}
	}
	var notifGrpcClient pb.NotificationServiceClient
	if scenario == "GRPC_PLAIN" {
		addr := fmt.Sprintf("%s:8082", notifUrl)
		conn, err := grpc.NewClient(addr, grpc.WithTransportCredentials(insecure.NewCredentials()))
		if err == nil {
			notifGrpcClient = pb.NewNotificationServiceClient(conn)
		}
	}
	return &PaymentService{
		db:              db,
		scenario:        scenario,
		notifUrl:        notifUrl,
		kafkaWriter:     writer,
		notifGrpcClient: notifGrpcClient,
	}
}

func (s *PaymentService) ProcessPayment(ctx context.Context, orderID string, amount float64, userID, paymentMethod, padding string) (*db.Payment, error) {
	slog.Info("Processing Payment", "order_id", orderID)
	payment := &db.Payment{
		ID:            uuid.New().String(),
		OrderID:       orderID,
		UserID:        userID,
		Amount:        amount,
		PaymentMethod: paymentMethod,
		Status:        "SUCCESS",
	}

	if err := s.db.Create(payment).Error; err != nil {
		slog.Error("Failed to create payment in DB", "error", err)
		return nil, err
	}

	err := s.notify(ctx, payment, padding)
	if err != nil {
		slog.Error("Notification call failed", "error", err)
		return nil, err
	}

	slog.Info("Payment processing completed", "payment_id", payment.ID)
	return payment, nil
}

func (s *PaymentService) notify(ctx context.Context, payment *db.Payment, padding string) error {
	if s.scenario == "REST_KAFKA" || s.scenario == "GRAPHQL_KAFKA" || s.scenario == "GRPC_KAFKA" {
		payload := map[string]interface{}{
			"payment_id":      payment.ID,
			"order_id":        payment.OrderID,
			"user_id":         payment.UserID,
			"status":          payment.Status,
			"payload_padding": padding,
		}
		b, _ := json.Marshal(payload)
		
		kCtx, cancel := context.WithTimeout(ctx, 30*time.Second) // <-- INCREASED TIMEOUT
		defer cancel()

		var err error
		// Bulletproof retry loop for Kafka Topic Auto-Creation & Leader Election lag
		for i := 0; i < 10; i++ {
			err = s.kafkaWriter.WriteMessages(kCtx, kafka.Message{
				Key:   []byte(payment.OrderID),
				Value: b,
				Time:  time.Now(),
			})
			if err == nil {
				break
			}
			time.Sleep(200 * time.Millisecond)
		}
		return err
	}

	switch s.scenario {
	case "REST_PLAIN":
		return s.callNotifREST(payment, padding)
	case "GRAPHQL_PLAIN":
		return s.callNotifGraphQL(payment, padding)
	case "GRPC_PLAIN":
		return s.callNotifGRPC(ctx, payment, padding)
	default:
		return s.callNotifREST(payment, padding)
	}
}

func (s *PaymentService) callNotifREST(payment *db.Payment, padding string) error {
	url := fmt.Sprintf("http://%s:8080/notification", s.notifUrl)
	payload := map[string]interface{}{
		"payment_id":      payment.ID,
		"order_id":        payment.OrderID,
		"user_id":         payment.UserID,
		"status":          payment.Status,
		"payload_padding": padding,
	}
	body, _ := json.Marshal(payload)
	req, _ := http.NewRequest("POST", url, bytes.NewBuffer(body))
	req.Header.Set("Content-Type", "application/json")

	client := &http.Client{Timeout: 5 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("notification failed")
	}
	return nil
}

func (s *PaymentService) callNotifGraphQL(payment *db.Payment, padding string) error {
	url := fmt.Sprintf("http://%s:8081/query", s.notifUrl)
	query := `mutation($input: SendNotificationInput!) { sendNotification(input: $input) { success message } }`
	variables := map[string]interface{}{
		"input": map[string]interface{}{
			"paymentId":      payment.ID,
			"orderId":        payment.OrderID,
			"userId":         payment.UserID,
			"status":         payment.Status,
			"payloadPadding": padding,
		},
	}
	payload := map[string]interface{}{
		"query":     query,
		"variables": variables,
	}
	body, _ := json.Marshal(payload)
	
	req, _ := http.NewRequest("POST", url, bytes.NewBuffer(body))
	req.Header.Set("Content-Type", "application/json")

	client := &http.Client{Timeout: 5 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("notification graphql failed")
	}
	return nil
}

func (s *PaymentService) callNotifGRPC(ctx context.Context, payment *db.Payment, padding string) error {
	client := s.notifGrpcClient
	if client == nil {
		addr := fmt.Sprintf("%s:8082", s.notifUrl)
		conn, err := grpc.NewClient(addr, grpc.WithTransportCredentials(insecure.NewCredentials()))
		if err != nil {
			return err
		}
		defer conn.Close()
		client = pb.NewNotificationServiceClient(conn)
	}

	req := &pb.SendNotificationRequest{
		PaymentId:      payment.ID,
		OrderId:        payment.OrderID,
		UserId:         payment.UserID,
		Status:         payment.Status,
		PayloadPadding: padding,
	}

	rpcCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	_, err := client.SendNotification(rpcCtx, req)
	return err
}
