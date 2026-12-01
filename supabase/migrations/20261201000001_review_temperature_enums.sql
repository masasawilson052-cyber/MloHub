-- Migration: 20261201000001_review_temperature_enums.sql
-- Description: Add TEMPERATURE to review_aspect_type_enum and FOOD_HOT / FOOD_COLD to review_tag_code_enum in their own migration.

ALTER TYPE public.review_aspect_type_enum ADD VALUE IF NOT EXISTS 'TEMPERATURE';
ALTER TYPE public.review_tag_code_enum ADD VALUE IF NOT EXISTS 'FOOD_HOT';
ALTER TYPE public.review_tag_code_enum ADD VALUE IF NOT EXISTS 'FOOD_COLD';
