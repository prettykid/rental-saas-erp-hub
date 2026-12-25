-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "inbound_batches" (
    "id" SERIAL NOT NULL,
    "source" TEXT NOT NULL,
    "file_name" TEXT,
    "raw_body" TEXT NOT NULL,
    "received_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inbound_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inbound_records" (
    "id" SERIAL NOT NULL,
    "batch_id" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "external_id" TEXT NOT NULL,
    "source_updated_at" TIMESTAMPTZ NOT NULL,
    "raw" JSONB NOT NULL,
    "content_hash" TEXT,
    "status" TEXT NOT NULL DEFAULT 'received',
    "error_code" TEXT,
    "error_detail" TEXT,
    "processed_at" TIMESTAMPTZ,
    "resolved_at" TIMESTAMPTZ,

    CONSTRAINT "inbound_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "products" (
    "id" SERIAL NOT NULL,
    "external_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "daily_rate" INTEGER NOT NULL,
    "active" BOOLEAN NOT NULL,
    "source_updated_at" TIMESTAMPTZ NOT NULL,
    "record_id" INTEGER NOT NULL,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transactions" (
    "id" SERIAL NOT NULL,
    "external_id" TEXT NOT NULL,
    "customer_code" TEXT NOT NULL,
    "customer_name" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "source_updated_at" TIMESTAMPTZ NOT NULL,
    "record_id" INTEGER NOT NULL,

    CONSTRAINT "transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transaction_lines" (
    "id" SERIAL NOT NULL,
    "transaction_id" INTEGER NOT NULL,
    "line_no" INTEGER NOT NULL,
    "product_id" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unit_price" INTEGER NOT NULL,

    CONSTRAINT "transaction_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "code_mappings" (
    "id" SERIAL NOT NULL,
    "kind" TEXT NOT NULL,
    "source_code" TEXT NOT NULL,
    "standard_code" TEXT NOT NULL,

    CONSTRAINT "code_mappings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "inbound_records_status_id_idx" ON "inbound_records"("status", "id");

-- CreateIndex
CREATE INDEX "inbound_records_type_external_id_idx" ON "inbound_records"("type", "external_id");

-- CreateIndex
CREATE UNIQUE INDEX "products_external_id_key" ON "products"("external_id");

-- CreateIndex
CREATE UNIQUE INDEX "transactions_external_id_key" ON "transactions"("external_id");

-- CreateIndex
CREATE UNIQUE INDEX "transaction_lines_transaction_id_line_no_key" ON "transaction_lines"("transaction_id", "line_no");

-- CreateIndex
CREATE UNIQUE INDEX "code_mappings_kind_source_code_key" ON "code_mappings"("kind", "source_code");

-- AddForeignKey
ALTER TABLE "inbound_records" ADD CONSTRAINT "inbound_records_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "inbound_batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transaction_lines" ADD CONSTRAINT "transaction_lines_transaction_id_fkey" FOREIGN KEY ("transaction_id") REFERENCES "transactions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transaction_lines" ADD CONSTRAINT "transaction_lines_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

