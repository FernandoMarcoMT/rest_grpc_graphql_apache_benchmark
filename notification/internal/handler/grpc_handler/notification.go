package grpc_handler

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
