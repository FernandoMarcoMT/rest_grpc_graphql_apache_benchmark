package graph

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
