package db

import (
	"fmt"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

type Payment struct {
	ID            string  `gorm:"primaryKey"`
	OrderID       string  `gorm:"not null"`
	UserID        string  `gorm:"not null"`
	Amount        float64 `gorm:"not null"`
	PaymentMethod string  `gorm:"not null"`
	Status        string  `gorm:"not null"`
}

func Connect(host, user, pass, dbname string) (*gorm.DB, error) {
	dsn := fmt.Sprintf("host=%s user=%s password=%s dbname=%s port=5432 sslmode=disable TimeZone=UTC", host, user, pass, dbname)
	db, err := gorm.Open(postgres.Open(dsn), &gorm.Config{})
	if err != nil {
		return nil, err
	}
	db.AutoMigrate(&Payment{})
	return db, nil
}
