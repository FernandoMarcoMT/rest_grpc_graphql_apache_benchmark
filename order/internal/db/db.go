package db

import (
	"fmt"
	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

type Order struct {
	ID              string  `gorm:"primaryKey"`
	UserID          string  `gorm:"not null"`
	ItemID          string  `gorm:"not null"`
	Quantity        int32   `gorm:"not null"`
	TotalAmount     float64 `gorm:"not null"`
	ShippingAddress string  `gorm:"not null"`
	Status          string  `gorm:"not null"`
}

func Connect(host, user, pass, dbname string) (*gorm.DB, error) {
	dsn := fmt.Sprintf("host=%s user=%s password=%s dbname=%s port=5432 sslmode=disable TimeZone=UTC", host, user, pass, dbname)
	db, err := gorm.Open(postgres.Open(dsn), &gorm.Config{})
	if err != nil {
		return nil, err
	}
	db.AutoMigrate(&Order{})
	return db, nil
}
