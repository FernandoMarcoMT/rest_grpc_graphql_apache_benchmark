import os

def write_file(path, content):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w') as f:
        f.write(content)

# ======== ORDER SERVICE ========
order_main = """package main

import (
	"log"
	"net"
	"net/http"
	"os"

	"order/internal/db"
	"order/internal/handler/graph"
	"order/internal/handler/grpc_handler"
	"order/internal/handler/rest"
	"order/internal/service"
	"order/pb"

	"github.com/99designs/gqlgen/graphql/handler"
	"github.com/gin-gonic/gin"
	"google.golang.org/grpc"
	"google.golang.org/grpc/reflection"
)

func main() {
	dbHost := getEnv("DB_HOST", "localhost")
	dbUser := getEnv("DB_USER", "user")
	dbPass := getEnv("DB_PASS", "password")
	dbName := getEnv("DB_NAME", "order_db")

	database, err := db.Connect(dbHost, dbUser, dbPass, dbName)
	if err != nil {
		log.Fatalf("Failed to connect to DB: %v", err)
	}

	scenario := getEnv("SCENARIO", "REST")
	paymentUrl := getEnv("PAYMENT_SERVICE_URL", "localhost")

	orderSvc := service.NewOrderService(database, scenario, paymentUrl)

	// REST
	go func() {
		gin.SetMode(gin.ReleaseMode)
		r := gin.Default()
		restHandler := rest.NewOrderHandler(orderSvc)
		r.POST("/order", restHandler.CreateOrder)
		log.Println("Starting REST server on :8080")
		r.Run(":8080")
	}()

	// GraphQL
	go func() {
		mux := http.NewServeMux()
		srv := handler.NewDefaultServer(graph.NewExecutableSchema(graph.Config{Resolvers: &graph.Resolver{OrderSvc: orderSvc}}))
		mux.Handle("/query", srv)
		log.Println("Starting GraphQL server on :8081")
		http.ListenAndServe(":8081", mux)
	}()

	// gRPC
	go func() {
		lis, err := net.Listen("tcp", ":8082")
		if err != nil {
			log.Fatalf("failed to listen: %v", err)
		}
		s := grpc.NewServer()
		pb.RegisterOrderServiceServer(s, grpc_handler.NewOrderGrpcHandler(orderSvc))
		reflection.Register(s)
		log.Println("Starting gRPC server on :8082")
		if err := s.Serve(lis); err != nil {
			log.Fatalf("failed to serve: %v", err)
		}
	}()

	select {}
}

func getEnv(key, fallback string) string {
	if value, ok := os.LookupEnv(key); ok {
		return value
	}
	return fallback
}
"""

order_service = """package service

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"

	"order/internal/db"
	"order/pb"

	"github.com/google/uuid"
	"google.golang.org/grpc"
	"google.golang.org/grpc/credentials/insecure"
	"gorm.io/gorm"
)

type OrderService struct {
	db         *gorm.DB
	scenario   string
	paymentUrl string
}

func NewOrderService(db *gorm.DB, scenario, paymentUrl string) *OrderService {
	return &OrderService{
		db:         db,
		scenario:   scenario,
		paymentUrl: paymentUrl,
	}
}

func (s *OrderService) CreateOrder(ctx context.Context, userID, itemID string, qty int32, amount float64, address, padding string) (*db.Order, error) {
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
		return nil, err
	}

	err := s.callPayment(ctx, order, padding)
	if err != nil {
		order.Status = "FAILED"
		s.db.Save(order)
		return nil, err
	}

	order.Status = "COMPLETED"
	s.db.Save(order)
	return order, nil
}

func (s *OrderService) callPayment(ctx context.Context, order *db.Order, padding string) error {
	switch s.scenario {
	case "REST", "REST + Kafka":
		return s.callPaymentREST(order, padding)
	case "GraphQL", "GraphQL + Kafka":
		return s.callPaymentGraphQL(order, padding)
	case "gRPC", "gRPC + Kafka":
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

	client := &http.Client{}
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
	resp, err := http.Post(url, "application/json", bytes.NewBuffer(body))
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
	addr := fmt.Sprintf("%s:8082", s.paymentUrl)
	conn, err := grpc.NewClient(addr, grpc.WithTransportCredentials(insecure.NewCredentials()))
	if err != nil {
		return err
	}
	defer conn.Close()

	client := pb.NewPaymentServiceClient(conn)
	req := &pb.ProcessPaymentRequest{
		OrderId:        order.ID,
		Amount:         float32(order.TotalAmount),
		UserId:         order.UserID,
		PaymentMethod:  "CREDIT_CARD",
		PayloadPadding: padding,
	}

	_, err = client.ProcessPayment(ctx, req)
	return err
}
"""

order_rest = """package rest

import (
	"net/http"
	"order/internal/service"
	"github.com/gin-gonic/gin"
)

type OrderHandler struct {
	svc *service.OrderService
}

func NewOrderHandler(svc *service.OrderService) *OrderHandler {
	return &OrderHandler{svc: svc}
}

type CreateOrderRequest struct {
	UserID          string  `json:"user_id"`
	ItemID          string  `json:"item_id"`
	Quantity        int32   `json:"quantity"`
	TotalAmount     float64 `json:"total_amount"`
	ShippingAddress string  `json:"shipping_address"`
	PayloadPadding  string  `json:"payload_padding"`
}

func (h *OrderHandler) CreateOrder(c *gin.Context) {
	var req CreateOrderRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	order, err := h.svc.CreateOrder(c.Request.Context(), req.UserID, req.ItemID, req.Quantity, req.TotalAmount, req.ShippingAddress, req.PayloadPadding)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"order_id": order.ID,
		"status":   order.Status,
		"message":  "Order processed",
	})
}
"""

order_grpc = """package grpc_handler

import (
	"context"
	"order/internal/service"
	"order/pb"
)

type OrderGrpcHandler struct {
	pb.UnimplementedOrderServiceServer
	svc *service.OrderService
}

func NewOrderGrpcHandler(svc *service.OrderService) *OrderGrpcHandler {
	return &OrderGrpcHandler{svc: svc}
}

func (h *OrderGrpcHandler) CreateOrder(ctx context.Context, req *pb.CreateOrderRequest) (*pb.CreateOrderResponse, error) {
	order, err := h.svc.CreateOrder(ctx, req.UserId, req.ItemId, req.Quantity, float64(req.TotalAmount), req.ShippingAddress, req.PayloadPadding)
	if err != nil {
		return nil, err
	}
	return &pb.CreateOrderResponse{
		OrderId: order.ID,
		Status:  order.Status,
		Message: "Order processed",
	}, nil
}
"""

order_graph = """package graph

import (
	"context"
	"order/internal/service"
)

type Resolver struct{
	OrderSvc *service.OrderService
}

func (r *mutationResolver) CreateOrder(ctx context.Context, input CreateOrderInput) (*CreateOrderResponse, error) {
	order, err := r.OrderSvc.CreateOrder(ctx, input.UserID, input.ItemID, int32(input.Quantity), input.TotalAmount, input.ShippingAddress, input.PayloadPadding)
	if err != nil {
		return nil, err
	}
	return &CreateOrderResponse{
		OrderID: order.ID,
		Status:  order.Status,
		Message: "Order processed",
	}, nil
}

func (r *mutationResolver) ProcessPayment(ctx context.Context, input ProcessPaymentInput) (*ProcessPaymentResponse, error) {
	return nil, nil // not implemented in order svc
}
func (r *mutationResolver) SendNotification(ctx context.Context, input SendNotificationInput) (*SendNotificationResponse, error) {
	return nil, nil // not implemented in order svc
}

func (r *queryResolver) Health(ctx context.Context) (string, error) {
	return "ok", nil
}

// Mutation returns MutationResolver implementation.
func (r *Resolver) Mutation() MutationResolver { return &mutationResolver{r} }

// Query returns QueryResolver implementation.
func (r *Resolver) Query() QueryResolver { return &queryResolver{r} }

type mutationResolver struct{ *Resolver }
type queryResolver struct{ *Resolver }
"""

write_file('order/cmd/main.go', order_main)
write_file('order/internal/service/order.go', order_service)
write_file('order/internal/handler/rest/order.go', order_rest)
write_file('order/internal/handler/grpc_handler/order.go', order_grpc)
write_file('order/internal/handler/graph/resolver.go', order_graph)


# ======== PAYMENT SERVICE ========
payment_main = """package main

import (
	"log"
	"net"
	"net/http"
	"os"

	"payment/internal/db"
	"payment/internal/handler/graph"
	"payment/internal/handler/grpc_handler"
	"payment/internal/handler/rest"
	"payment/internal/service"
	"payment/pb"

	"github.com/99designs/gqlgen/graphql/handler"
	"github.com/gin-gonic/gin"
	"google.golang.org/grpc"
	"google.golang.org/grpc/reflection"
)

func main() {
	dbHost := getEnv("DB_HOST", "localhost")
	dbUser := getEnv("DB_USER", "user")
	dbPass := getEnv("DB_PASS", "password")
	dbName := getEnv("DB_NAME", "payment_db")

	database, err := db.Connect(dbHost, dbUser, dbPass, dbName)
	if err != nil {
		log.Fatalf("Failed to connect to DB: %v", err)
	}

	scenario := getEnv("SCENARIO", "REST")
	notifUrl := getEnv("NOTIFICATION_SERVICE_URL", "localhost")
	kafkaBrokers := getEnv("KAFKA_BROKERS", "localhost:9092")

	paymentSvc := service.NewPaymentService(database, scenario, notifUrl, kafkaBrokers)

	// REST
	go func() {
		gin.SetMode(gin.ReleaseMode)
		r := gin.Default()
		restHandler := rest.NewPaymentHandler(paymentSvc)
		r.POST("/payment", restHandler.ProcessPayment)
		log.Println("Starting REST server on :8080")
		r.Run(":8080")
	}()

	// GraphQL
	go func() {
		mux := http.NewServeMux()
		srv := handler.NewDefaultServer(graph.NewExecutableSchema(graph.Config{Resolvers: &graph.Resolver{PaymentSvc: paymentSvc}}))
		mux.Handle("/query", srv)
		log.Println("Starting GraphQL server on :8081")
		http.ListenAndServe(":8081", mux)
	}()

	// gRPC
	go func() {
		lis, err := net.Listen("tcp", ":8082")
		if err != nil {
			log.Fatalf("failed to listen: %v", err)
		}
		s := grpc.NewServer()
		pb.RegisterPaymentServiceServer(s, grpc_handler.NewPaymentGrpcHandler(paymentSvc))
		reflection.Register(s)
		log.Println("Starting gRPC server on :8082")
		if err := s.Serve(lis); err != nil {
			log.Fatalf("failed to serve: %v", err)
		}
	}()

	select {}
}

func getEnv(key, fallback string) string {
	if value, ok := os.LookupEnv(key); ok {
		return value
	}
	return fallback
}
"""

payment_service = """package service

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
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
	db          *gorm.DB
	scenario    string
	notifUrl    string
	kafkaWriter *kafka.Writer
}

func NewPaymentService(db *gorm.DB, scenario, notifUrl, kafkaBrokers string) *PaymentService {
	var writer *kafka.Writer
	if scenario == "REST + Kafka" || scenario == "GraphQL + Kafka" || scenario == "gRPC + Kafka" {
		writer = &kafka.Writer{
			Addr:     kafka.TCP(kafkaBrokers),
			Topic:    "payment.completed",
			Balancer: &kafka.LeastBytes{},
		}
	}
	return &PaymentService{
		db:          db,
		scenario:    scenario,
		notifUrl:    notifUrl,
		kafkaWriter: writer,
	}
}

func (s *PaymentService) ProcessPayment(ctx context.Context, orderID string, amount float64, userID, paymentMethod, padding string) (*db.Payment, error) {
	payment := &db.Payment{
		ID:            uuid.New().String(),
		OrderID:       orderID,
		UserID:        userID,
		Amount:        amount,
		PaymentMethod: paymentMethod,
		Status:        "SUCCESS",
	}

	if err := s.db.Create(payment).Error; err != nil {
		return nil, err
	}

	err := s.notify(ctx, payment, padding)
	if err != nil {
		return nil, err
	}

	return payment, nil
}

func (s *PaymentService) notify(ctx context.Context, payment *db.Payment, padding string) error {
	if s.scenario == "REST + Kafka" || s.scenario == "GraphQL + Kafka" || s.scenario == "gRPC + Kafka" {
		payload := map[string]interface{}{
			"payment_id":      payment.ID,
			"order_id":        payment.OrderID,
			"user_id":         payment.UserID,
			"status":          payment.Status,
			"payload_padding": padding,
		}
		b, _ := json.Marshal(payload)
		err := s.kafkaWriter.WriteMessages(ctx, kafka.Message{
			Key:   []byte(payment.OrderID),
			Value: b,
			Time:  time.Now(),
		})
		return err
	}

	switch s.scenario {
	case "REST":
		return s.callNotifREST(payment, padding)
	case "GraphQL":
		return s.callNotifGraphQL(payment, padding)
	case "gRPC":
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

	client := &http.Client{}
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
	resp, err := http.Post(url, "application/json", bytes.NewBuffer(body))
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
	addr := fmt.Sprintf("%s:8082", s.notifUrl)
	conn, err := grpc.NewClient(addr, grpc.WithTransportCredentials(insecure.NewCredentials()))
	if err != nil {
		return err
	}
	defer conn.Close()

	client := pb.NewNotificationServiceClient(conn)
	req := &pb.SendNotificationRequest{
		PaymentId:      payment.ID,
		OrderId:        payment.OrderID,
		UserId:         payment.UserID,
		Status:         payment.Status,
		PayloadPadding: padding,
	}

	_, err = client.SendNotification(ctx, req)
	return err
}
"""

payment_rest = """package rest

import (
	"net/http"
	"payment/internal/service"
	"github.com/gin-gonic/gin"
)

type PaymentHandler struct {
	svc *service.PaymentService
}

func NewPaymentHandler(svc *service.PaymentService) *PaymentHandler {
	return &PaymentHandler{svc: svc}
}

type ProcessPaymentRequest struct {
	OrderID        string  `json:"order_id"`
	Amount         float64 `json:"amount"`
	UserID         string  `json:"user_id"`
	PaymentMethod  string  `json:"payment_method"`
	PayloadPadding string  `json:"payload_padding"`
}

func (h *PaymentHandler) ProcessPayment(c *gin.Context) {
	var req ProcessPaymentRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	payment, err := h.svc.ProcessPayment(c.Request.Context(), req.OrderID, req.Amount, req.UserID, req.PaymentMethod, req.PayloadPadding)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"payment_id": payment.ID,
		"status":     payment.Status,
		"message":    "Payment processed",
	})
}
"""

payment_grpc = """package grpc_handler

import (
	"context"
	"payment/internal/service"
	"payment/pb"
)

type PaymentGrpcHandler struct {
	pb.UnimplementedPaymentServiceServer
	svc *service.PaymentService
}

func NewPaymentGrpcHandler(svc *service.PaymentService) *PaymentGrpcHandler {
	return &PaymentGrpcHandler{svc: svc}
}

func (h *PaymentGrpcHandler) ProcessPayment(ctx context.Context, req *pb.ProcessPaymentRequest) (*pb.ProcessPaymentResponse, error) {
	payment, err := h.svc.ProcessPayment(ctx, req.OrderId, float64(req.Amount), req.UserId, req.PaymentMethod, req.PayloadPadding)
	if err != nil {
		return nil, err
	}
	return &pb.ProcessPaymentResponse{
		PaymentId: payment.ID,
		Status:    payment.Status,
		Message:   "Payment processed",
	}, nil
}
"""

payment_graph = """package graph

import (
	"context"
	"payment/internal/service"
)

type Resolver struct{
	PaymentSvc *service.PaymentService
}

func (r *mutationResolver) CreateOrder(ctx context.Context, input CreateOrderInput) (*CreateOrderResponse, error) {
	return nil, nil 
}

func (r *mutationResolver) ProcessPayment(ctx context.Context, input ProcessPaymentInput) (*ProcessPaymentResponse, error) {
	payment, err := r.PaymentSvc.ProcessPayment(ctx, input.OrderID, input.Amount, input.UserID, input.PaymentMethod, input.PayloadPadding)
	if err != nil {
		return nil, err
	}
	return &ProcessPaymentResponse{
		PaymentID: payment.ID,
		Status:    payment.Status,
		Message:   "Payment processed",
	}, nil
}
func (r *mutationResolver) SendNotification(ctx context.Context, input SendNotificationInput) (*SendNotificationResponse, error) {
	return nil, nil
}

func (r *queryResolver) Health(ctx context.Context) (string, error) {
	return "ok", nil
}

func (r *Resolver) Mutation() MutationResolver { return &mutationResolver{r} }
func (r *Resolver) Query() QueryResolver { return &queryResolver{r} }
type mutationResolver struct{ *Resolver }
type queryResolver struct{ *Resolver }
"""

write_file('payment/cmd/main.go', payment_main)
write_file('payment/internal/service/payment.go', payment_service)
write_file('payment/internal/handler/rest/payment.go', payment_rest)
write_file('payment/internal/handler/grpc_handler/payment.go', payment_grpc)
write_file('payment/internal/handler/graph/resolver.go', payment_graph)

# ======== NOTIFICATION SERVICE ========
notif_main = """package main

import (
	"log"
	"net"
	"net/http"
	"os"

	"notification/internal/db"
	"notification/internal/handler/graph"
	"notification/internal/handler/grpc_handler"
	"notification/internal/handler/rest"
	"notification/internal/service"
	"notification/pb"

	"github.com/99designs/gqlgen/graphql/handler"
	"github.com/gin-gonic/gin"
	"google.golang.org/grpc"
	"google.golang.org/grpc/reflection"
)

func main() {
	dbHost := getEnv("DB_HOST", "localhost")
	dbUser := getEnv("DB_USER", "user")
	dbPass := getEnv("DB_PASS", "password")
	dbName := getEnv("DB_NAME", "notification_db")

	database, err := db.Connect(dbHost, dbUser, dbPass, dbName)
	if err != nil {
		log.Fatalf("Failed to connect to DB: %v", err)
	}

	scenario := getEnv("SCENARIO", "REST")
	kafkaBrokers := getEnv("KAFKA_BROKERS", "localhost:9092")

	notifSvc := service.NewNotificationService(database)

	if scenario == "REST + Kafka" || scenario == "GraphQL + Kafka" || scenario == "gRPC + Kafka" {
		go notifSvc.StartKafkaConsumer(kafkaBrokers, "payment.completed")
	}

	// REST
	go func() {
		gin.SetMode(gin.ReleaseMode)
		r := gin.Default()
		restHandler := rest.NewNotificationHandler(notifSvc)
		r.POST("/notification", restHandler.SendNotification)
		log.Println("Starting REST server on :8080")
		r.Run(":8080")
	}()

	// GraphQL
	go func() {
		mux := http.NewServeMux()
		srv := handler.NewDefaultServer(graph.NewExecutableSchema(graph.Config{Resolvers: &graph.Resolver{NotifSvc: notifSvc}}))
		mux.Handle("/query", srv)
		log.Println("Starting GraphQL server on :8081")
		http.ListenAndServe(":8081", mux)
	}()

	// gRPC
	go func() {
		lis, err := net.Listen("tcp", ":8082")
		if err != nil {
			log.Fatalf("failed to listen: %v", err)
		}
		s := grpc.NewServer()
		pb.RegisterNotificationServiceServer(s, grpc_handler.NewNotificationGrpcHandler(notifSvc))
		reflection.Register(s)
		log.Println("Starting gRPC server on :8082")
		if err := s.Serve(lis); err != nil {
			log.Fatalf("failed to serve: %v", err)
		}
	}()

	select {}
}

func getEnv(key, fallback string) string {
	if value, ok := os.LookupEnv(key); ok {
		return value
	}
	return fallback
}
"""

notif_service = """package service

import (
	"context"
	"encoding/json"
	"log"

	"notification/internal/db"
	"github.com/segmentio/kafka-go"
	"gorm.io/gorm"
)

type NotificationService struct {
	db *gorm.DB
}

func NewNotificationService(db *gorm.DB) *NotificationService {
	return &NotificationService{
		db: db,
	}
}

func (s *NotificationService) SendNotification(ctx context.Context, paymentID, orderID, userID, status, padding string) error {
	logEntry := &db.NotificationLog{
		PaymentID: paymentID,
		OrderID:   orderID,
		UserID:    userID,
		Status:    status,
		Message:   "Notification processed",
	}

	return s.db.Create(logEntry).Error
}

func (s *NotificationService) StartKafkaConsumer(brokers, topic string) {
	r := kafka.NewReader(kafka.ReaderConfig{
		Brokers:   []string{brokers},
		GroupID:   "notification-group",
		Topic:     topic,
		MinBytes:  10e3,
		MaxBytes:  10e6,
	})
	log.Println("Kafka Consumer started on topic:", topic)
	for {
		m, err := r.ReadMessage(context.Background())
		if err != nil {
			log.Printf("could not read message: %v", err)
			break
		}
		var payload map[string]interface{}
		json.Unmarshal(m.Value, &payload)
		paymentID := payload["payment_id"].(string)
		orderID := payload["order_id"].(string)
		userID := payload["user_id"].(string)
		status := payload["status"].(string)
		padding := payload["payload_padding"].(string)

		s.SendNotification(context.Background(), paymentID, orderID, userID, status, padding)
	}
}
"""

notif_rest = """package rest

import (
	"net/http"
	"notification/internal/service"
	"github.com/gin-gonic/gin"
)

type NotificationHandler struct {
	svc *service.NotificationService
}

func NewNotificationHandler(svc *service.NotificationService) *NotificationHandler {
	return &NotificationHandler{svc: svc}
}

type SendNotificationRequest struct {
	PaymentID      string `json:"payment_id"`
	OrderID        string `json:"order_id"`
	UserID         string `json:"user_id"`
	Status         string `json:"status"`
	PayloadPadding string `json:"payload_padding"`
}

func (h *NotificationHandler) SendNotification(c *gin.Context) {
	var req SendNotificationRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	err := h.svc.SendNotification(c.Request.Context(), req.PaymentID, req.OrderID, req.UserID, req.Status, req.PayloadPadding)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"success": true,
		"message": "Notification sent",
	})
}
"""

notif_grpc = """package grpc_handler

import (
	"context"
	"notification/internal/service"
	"notification/pb"
)

type NotificationGrpcHandler struct {
	pb.UnimplementedNotificationServiceServer
	svc *service.NotificationService
}

func NewNotificationGrpcHandler(svc *service.NotificationService) *NotificationGrpcHandler {
	return &NotificationGrpcHandler{svc: svc}
}

func (h *NotificationGrpcHandler) SendNotification(ctx context.Context, req *pb.SendNotificationRequest) (*pb.SendNotificationResponse, error) {
	err := h.svc.SendNotification(ctx, req.PaymentId, req.OrderId, req.UserId, req.Status, req.PayloadPadding)
	if err != nil {
		return nil, err
	}
	return &pb.SendNotificationResponse{
		Success: true,
		Message: "Notification sent",
	}, nil
}
"""

notif_graph = """package graph

import (
	"context"
	"notification/internal/service"
)

type Resolver struct{
	NotifSvc *service.NotificationService
}

func (r *mutationResolver) CreateOrder(ctx context.Context, input CreateOrderInput) (*CreateOrderResponse, error) {
	return nil, nil 
}
func (r *mutationResolver) ProcessPayment(ctx context.Context, input ProcessPaymentInput) (*ProcessPaymentResponse, error) {
	return nil, nil
}
func (r *mutationResolver) SendNotification(ctx context.Context, input SendNotificationInput) (*SendNotificationResponse, error) {
	err := r.NotifSvc.SendNotification(ctx, input.PaymentID, input.OrderID, input.UserID, input.Status, input.PayloadPadding)
	if err != nil {
		return nil, err
	}
	return &SendNotificationResponse{
		Success: true,
		Message: "Notification sent",
	}, nil
}

func (r *queryResolver) Health(ctx context.Context) (string, error) {
	return "ok", nil
}

func (r *Resolver) Mutation() MutationResolver { return &mutationResolver{r} }
func (r *Resolver) Query() QueryResolver { return &queryResolver{r} }
type mutationResolver struct{ *Resolver }
type queryResolver struct{ *Resolver }
"""

write_file('notification/cmd/main.go', notif_main)
write_file('notification/internal/service/notification.go', notif_service)
write_file('notification/internal/handler/rest/notification.go', notif_rest)
write_file('notification/internal/handler/grpc_handler/notification.go', notif_grpc)
write_file('notification/internal/handler/graph/resolver.go', notif_graph)

print("All services generated successfully!")
