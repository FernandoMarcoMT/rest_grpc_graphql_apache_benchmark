package service

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"time"

	"order/internal/db"
	"order/pb"

	"github.com/google/uuid"
	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials/insecure"
	"gorm.io/gorm"
)

type OrderService struct {
	db                *gorm.DB
	scenario          string
	paymentUrl        string
	paymentGrpcClient pb.PaymentServiceClient
}

func NewOrderService(db *gorm.DB, scenario, paymentUrl string) *OrderService {
	var grpcClient pb.PaymentServiceClient
	if scenario == "GRPC_PLAIN" || scenario == "GRPC_KAFKA" {
		addr := fmt.Sprintf("%s:8082", paymentUrl)
		conn, err := grpc.NewClient(addr, grpc.WithTransportCredentials(insecure.NewCredentials()))
		if err == nil {
			grpcClient = pb.NewPaymentServiceClient(conn)
		}
	}
	return &OrderService{
		db:                db,
		scenario:          scenario,
		paymentUrl:        paymentUrl,
		paymentGrpcClient: grpcClient,
	}
}

func (s *OrderService) CreateOrder(ctx context.Context, userID, itemID string, qty int32, amount float64, address, padding string) (*db.Order, error) {
	slog.Info("Processing CreateOrder", "user_id", userID, "item_id", itemID)
	order := &db.Order{
		ID:              uuid.New().String(),
		UserID:          userID,
		ItemID:          itemID,
		Quantity:        qty,
		TotalAmount:     amount,
		ShippingAddress: address,
		Status:          "PENDING",
	}

	if err := s.db.Create(order).Error; err != nil {
		slog.Error("Failed to create order in DB", "error", err)
		return nil, err
	}

	err := s.callPayment(ctx, order, padding)
	if err != nil {
		slog.Error("Payment call failed", "error", err)
		order.Status = "FAILED"
		s.db.Save(order)
		return nil, err
	}

	order.Status = "COMPLETED"
	s.db.Save(order)
	slog.Info("Order processing completed", "order_id", order.ID)
	return order, nil
}

func (s *OrderService) callPayment(ctx context.Context, order *db.Order, padding string) error {
	switch s.scenario {
	case "REST", "REST_PLAIN", "REST_KAFKA":
		return s.callPaymentREST(order, padding)
	case "GraphQL", "GRAPHQL_PLAIN", "GRAPHQL_KAFKA":
		return s.callPaymentGraphQL(order, padding)
	case "gRPC", "GRPC_PLAIN", "GRPC_KAFKA":
		return s.callPaymentGRPC(ctx, order, padding)
	default:
		return s.callPaymentREST(order, padding)
	}
}

func (s *OrderService) callPaymentREST(order *db.Order, padding string) error {
	url := fmt.Sprintf("http://%s:8080/payment", s.paymentUrl)
	payload := map[string]interface{}{
		"order_id":        order.ID,
		"amount":          order.TotalAmount,
		"user_id":         order.UserID,
		"payment_method":  "CREDIT_CARD",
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
		return fmt.Errorf("payment failed with status: %d", resp.StatusCode)
	}
	return nil
}

func (s *OrderService) callPaymentGraphQL(order *db.Order, padding string) error {
	url := fmt.Sprintf("http://%s:8081/query", s.paymentUrl)
	query := `mutation($input: ProcessPaymentInput!) { processPayment(input: $input) { paymentId status } }`
	variables := map[string]interface{}{
		"input": map[string]interface{}{
			"orderId":        order.ID,
			"amount":         order.TotalAmount,
			"userId":         order.UserID,
			"paymentMethod":  "CREDIT_CARD",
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
		return fmt.Errorf("payment graphql failed")
	}
	return nil
}

func (s *OrderService) callPaymentGRPC(ctx context.Context, order *db.Order, padding string) error {
	client := s.paymentGrpcClient
	if client == nil {
		addr := fmt.Sprintf("%s:8082", s.paymentUrl)
		conn, err := grpc.NewClient(addr, grpc.WithTransportCredentials(insecure.NewCredentials()))
		if err != nil {
			return err
		}
		defer conn.Close()
		client = pb.NewPaymentServiceClient(conn)
	}

	req := &pb.ProcessPaymentRequest{
		OrderId:        order.ID,
		Amount:         float32(order.TotalAmount),
		UserId:         order.UserID,
		PaymentMethod:  "CREDIT_CARD",
		PayloadPadding: padding,
	}

	rpcCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	_, err := client.ProcessPayment(rpcCtx, req)
	return err
}
