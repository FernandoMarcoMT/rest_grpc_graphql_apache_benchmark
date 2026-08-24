package main

import (
	"log/slog"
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
	"github.com/prometheus/client_golang/prometheus/promhttp"
	"google.golang.org/grpc"
	"google.golang.org/grpc/reflection"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))
	slog.SetDefault(logger)

	dbHost := getEnv("DB_HOST", "localhost")
	dbUser := getEnv("DB_USER", "user")
	dbPass := getEnv("DB_PASS", "password")
	dbName := getEnv("DB_NAME", "payment_db")

	database, err := db.Connect(dbHost, dbUser, dbPass, dbName)
	if err != nil {
		slog.Error("Failed to connect to DB", "error", err)
		os.Exit(1)
	}

	scenario := getEnv("SCENARIO", "REST")
	notifUrl := getEnv("NOTIFICATION_SERVICE_URL", "localhost")
	kafkaBrokers := getEnv("KAFKA_BROKERS", "localhost:9092")

	paymentSvc := service.NewPaymentService(database, scenario, notifUrl, kafkaBrokers)

	go func() {
		mux := http.NewServeMux()
		mux.Handle("/metrics", promhttp.Handler())
		slog.Info("Starting Metrics server on :9091")
		http.ListenAndServe(":9091", mux)
	}()

	go func() {
		gin.SetMode(gin.ReleaseMode)
		r := gin.Default()
		restHandler := rest.NewPaymentHandler(paymentSvc)
		r.POST("/payment", restHandler.ProcessPayment)
		slog.Info("Starting REST server on :8080")
		r.Run(":8080")
	}()

	go func() {
		mux := http.NewServeMux()
		srv := handler.NewDefaultServer(graph.NewExecutableSchema(graph.Config{Resolvers: &graph.Resolver{PaymentSvc: paymentSvc}}))
		mux.Handle("/query", srv)
		slog.Info("Starting GraphQL server on :8081")
		http.ListenAndServe(":8081", mux)
	}()

	go func() {
		lis, err := net.Listen("tcp", ":8082")
		if err != nil {
			slog.Error("failed to listen gRPC", "error", err)
			os.Exit(1)
		}
		s := grpc.NewServer()
		pb.RegisterPaymentServiceServer(s, grpc_handler.NewPaymentGrpcHandler(paymentSvc))
		reflection.Register(s)
		slog.Info("Starting gRPC server on :8082")
		if err := s.Serve(lis); err != nil {
			slog.Error("failed to serve gRPC", "error", err)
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
