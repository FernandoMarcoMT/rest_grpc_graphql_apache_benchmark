package db

import (
	"fmt"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

type NotificationLog struct {
	ID        uint   `gorm:"primaryKey;autoIncrement"`
	PaymentID string `gorm:"not null"`
	OrderID   string `gorm:"not null"`
	UserID    string `gorm:"not null"`
	Status    string `gorm:"not null"`
	Message   string `gorm:"not null"`
}

func Connect(host, user, pass, dbname string) (*gorm.DB, error) {
	dsn := fmt.Sprintf("host=%s user=%s password=%s dbname=%s port=5432 sslmode=disable TimeZone=UTC", host, user, pass, dbname)
	db, err := gorm.Open(postgres.Open(dsn), &gorm.Config{})
	if err != nil {
		return nil, err
	}
	db.AutoMigrate(&NotificationLog{})
	return db, nil
}
