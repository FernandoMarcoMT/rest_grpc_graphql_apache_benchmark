package grpc_handler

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
