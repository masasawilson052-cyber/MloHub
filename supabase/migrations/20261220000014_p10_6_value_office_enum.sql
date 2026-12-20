-- P10-6: Add COMPANY_BILLING to payment_method_enum in its own transaction
ALTER TYPE public.payment_method_enum ADD VALUE IF NOT EXISTS 'COMPANY_BILLING';
