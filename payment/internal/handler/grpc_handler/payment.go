package grpc_handler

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
