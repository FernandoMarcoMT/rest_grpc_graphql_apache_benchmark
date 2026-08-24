package graph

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
