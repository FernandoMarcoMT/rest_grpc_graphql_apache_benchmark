package service

import (
	"context"
	"encoding/json"
	"log/slog"
	"time"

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
	slog.Info("Processing Notification", "payment_id", paymentID)
	logEntry := &db.NotificationLog{
		PaymentID: paymentID,
		OrderID:   orderID,
		UserID:    userID,
		Status:    status,
		Message:   "Notification processed",
	}

	if err := s.db.Create(logEntry).Error; err != nil {
		slog.Error("Failed to insert notification log", "error", err)
		return err
	}

	slog.Info("Notification processing completed", "payment_id", paymentID)
	return nil
}

func (s *NotificationService) StartKafkaConsumer(brokers, topic string) {
	r := kafka.NewReader(kafka.ReaderConfig{
		Brokers:     []string{brokers},
		GroupID:     "notification-group",
		Topic:       topic,
		MinBytes:    1,
		MaxBytes:    10e6,
		MaxWait:     100 * time.Millisecond,
		StartOffset: kafka.FirstOffset,
	})
	slog.Info("Kafka Consumer started", "topic", topic)
	for {
		m, err := r.ReadMessage(context.Background())
		if err != nil {
			slog.Error("could not read message", "error", err)
			time.Sleep(1 * time.Second)
			continue
		}
		var payload map[string]interface{}
		if err := json.Unmarshal(m.Value, &payload); err != nil {
			slog.Error("Failed to unmarshal kafka message", "error", err)
			continue
		}
		paymentID, _ := payload["payment_id"].(string)
		orderID, _ := payload["order_id"].(string)
		userID, _ := payload["user_id"].(string)
		status, _ := payload["status"].(string)
		padding, _ := payload["payload_padding"].(string)

		if paymentID != "" {
			s.SendNotification(context.Background(), paymentID, orderID, userID, status, padding)
		}
	}
}
