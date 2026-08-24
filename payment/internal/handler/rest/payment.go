package rest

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
