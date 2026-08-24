package graph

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
