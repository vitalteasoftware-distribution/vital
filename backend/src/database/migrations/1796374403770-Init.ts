import { MigrationInterface, QueryRunner } from "typeorm";

export class Init1796374403770 implements MigrationInterface {
    name = 'Init1796374403770'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS "uuid-ossp"`);
        await queryRunner.query(`CREATE SEQUENCE IF NOT EXISTS shop_code_seq START 1`);
        await queryRunner.query(`CREATE TABLE "roles" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "code" character varying NOT NULL, "name_en" character varying NOT NULL, "name_ur" character varying NOT NULL, "scope" character varying(20) NOT NULL, "bind_device" boolean NOT NULL DEFAULT false, "is_system" boolean NOT NULL DEFAULT false, "permissions" text array NOT NULL DEFAULT '{}', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "UQ_f6d54f95c31b73fb1bdd8e91d0c" UNIQUE ("code"), CONSTRAINT "PK_c1433d71a4838793a49dcad46ab" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "users" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "username" character varying NOT NULL, "full_name" character varying NOT NULL, "full_name_ur" character varying, "phone" character varying, "password_hash" character varying NOT NULL, "must_change_password" boolean NOT NULL DEFAULT true, "language" character varying(2) NOT NULL DEFAULT 'en', "status" character varying(10) NOT NULL DEFAULT 'active', "role_id" uuid NOT NULL, "zone_id" uuid, "depot_id" uuid, "distributor_id" uuid, "supervisor_id" uuid, "vehicle_no" character varying, "discount_cap_pct" numeric(5,2), "failed_logins" integer NOT NULL DEFAULT '0', "locked_until" TIMESTAMP WITH TIME ZONE, "last_login_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_a3ffb1c0c8416b9fc6f907b7433" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_fe0bb3f6520ee0469504521e71" ON "users" ("username") `);
        await queryRunner.query(`CREATE TABLE "devices" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "device_id" character varying NOT NULL, "name" character varying, "platform" character varying(20) NOT NULL, "app_version" character varying, "active" boolean NOT NULL DEFAULT true, "bound_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "last_seen_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_b1514758245c12daf43486dd1f0" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_c11e8dd1ff625b158b0c160e4e" ON "devices" ("user_id", "device_id") `);
        await queryRunner.query(`CREATE TABLE "sessions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "device_row_id" uuid NOT NULL, "refresh_hash" character varying NOT NULL, "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL, "revoked_at" TIMESTAMP WITH TIME ZONE, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_3238ef96f18b355b671619111bc" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_085d540d9f418cfbdc7bd55bb1" ON "sessions" ("user_id") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_0be384894b8949610f7915d19b" ON "sessions" ("refresh_hash") `);
        await queryRunner.query(`CREATE TABLE "zones" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "code" character varying NOT NULL, "name_en" character varying NOT NULL, "name_ur" character varying, "active" boolean NOT NULL DEFAULT true, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_880484a43ca311707b05895bd4a" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_86b75386fa58bba36cce8754fe" ON "zones" ("code") `);
        await queryRunner.query(`CREATE TABLE "depots" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "code" character varying NOT NULL, "name_en" character varying NOT NULL, "name_ur" character varying, "is_central" boolean NOT NULL DEFAULT false, "address" character varying, "active" boolean NOT NULL DEFAULT true, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_d2b12c598f7da47275e8fb7c9fd" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_31b63efe71ee2113a5c83b9177" ON "depots" ("code") `);
        await queryRunner.query(`CREATE TABLE "distributors" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "code" character varying NOT NULL, "business_name" character varying NOT NULL, "business_name_ur" character varying, "owner_name" character varying, "cnic" character varying, "phone" character varying, "phone2" character varying, "address" character varying, "lat" numeric(9,6), "lng" numeric(9,6), "zone_id" uuid NOT NULL, "so_user_id" uuid, "depot_id" uuid NOT NULL, "payment_terms" character varying(10) NOT NULL DEFAULT 'advance', "credit_mode" character varying(10) NOT NULL DEFAULT 'off', "credit_limit" bigint NOT NULL DEFAULT '0', "credit_days" integer, "invoice_timing" character varying(10) NOT NULL DEFAULT 'delivery', "status" character varying(10) NOT NULL DEFAULT 'active', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_a3741291eb0af96f795b25d90b4" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_49d4b09383751e0af1646bdb88" ON "distributors" ("code") `);
        await queryRunner.query(`CREATE INDEX "IDX_b05620b777f3d0af6d0c6b4175" ON "distributors" ("zone_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_4b1700f5a0d217843648dc5d1b" ON "distributors" ("so_user_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_da8782b92086de0e536bd2c013" ON "distributors" ("depot_id") `);
        await queryRunner.query(`CREATE TABLE "routes" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "distributor_id" uuid NOT NULL, "code" character varying NOT NULL, "name_en" character varying NOT NULL, "name_ur" character varying, "weekdays" integer array NOT NULL DEFAULT '{}', "salesman_user_id" uuid, "active" boolean NOT NULL DEFAULT true, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_76100511cdfa1d013c859f01d8b" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_2dcb4bedf9ee45b3bbb10ce16c" ON "routes" ("distributor_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_f892e932dcf096d9c2aac42c26" ON "routes" ("salesman_user_id") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_14d085bcf581c807408bc109a5" ON "routes" ("distributor_id", "code") `);
        await queryRunner.query(`CREATE TABLE "shops" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "code" character varying NOT NULL, "distributor_id" uuid NOT NULL, "route_id" uuid, "visit_order" integer NOT NULL DEFAULT '0', "shop_name" character varying NOT NULL, "shop_name_ur" character varying, "owner_name" character varying, "phone" character varying, "whatsapp" character varying, "address" character varying, "lat" numeric(9,6), "lng" numeric(9,6), "category" character varying(12) NOT NULL DEFAULT 'retail', "credit_mode" character varying(10) NOT NULL DEFAULT 'off', "credit_limit" bigint NOT NULL DEFAULT '0', "receipt_pref" character varying(10) NOT NULL DEFAULT 'both', "status" character varying(10) NOT NULL DEFAULT 'active', "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_3c6aaa6607d287de99815e60b96" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_da5c5ea63faff39450f03e9b06" ON "shops" ("code") `);
        await queryRunner.query(`CREATE INDEX "IDX_db878a529b64e636fa22536eb0" ON "shops" ("distributor_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_d6e15d79974eb36b6781db858a" ON "shops" ("route_id") `);
        await queryRunner.query(`CREATE TABLE "products" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "code" character varying NOT NULL, "name_en" character varying NOT NULL, "name_ur" character varying, "outer_unit" character varying(10) NOT NULL, "inner_unit" character varying(10) NOT NULL, "inner_per_outer" integer NOT NULL, "inner_weight_g" numeric(10,3) NOT NULL, "barcode" character varying, "sort_order" integer NOT NULL DEFAULT '0', "active" boolean NOT NULL DEFAULT true, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_0806c755e0aca124e67c0cf6d7d" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_7cfc24d6c24f0ec91294003d6b" ON "products" ("code") `);
        await queryRunner.query(`CREATE TABLE "product_prices" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "product_id" uuid NOT NULL, "effective_from" date NOT NULL, "distributor_price" bigint NOT NULL, "shop_price_outer" bigint NOT NULL, "shop_price_inner" bigint NOT NULL, "mrp_inner" bigint, "note" character varying, "created_by" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_31c33ddacf759f7c0e5d327c4bb" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_e19b4d35c530ecf91787523fd9" ON "product_prices" ("product_id", "effective_from") `);
        await queryRunner.query(`CREATE TABLE "ledger_entries" ("id" BIGSERIAL NOT NULL, "account_type" character varying(12) NOT NULL, "account_id" uuid NOT NULL, "entry_date" date NOT NULL, "doc_type" character varying(20) NOT NULL, "doc_id" uuid, "doc_no" character varying, "debit" bigint NOT NULL DEFAULT '0', "credit" bigint NOT NULL DEFAULT '0', "narration" character varying, "reversal_of" bigint, "created_by" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_6efcb84411d3f08b08450ae75d5" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "uq_ledger_opening" ON "ledger_entries" ("account_type", "account_id") WHERE doc_type = 'opening'`);
        await queryRunner.query(`CREATE INDEX "IDX_b063d74ca7fbfe6e3ecaef9617" ON "ledger_entries" ("account_type", "account_id", "entry_date") `);
        await queryRunner.query(`CREATE TABLE "audit_log" ("id" BIGSERIAL NOT NULL, "at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "user_id" uuid, "device_id" character varying, "action" character varying(30) NOT NULL, "entity" character varying(40) NOT NULL, "entity_id" character varying, "before" jsonb, "after" jsonb, "ip" character varying, CONSTRAINT "PK_07fefa57f7f5ab8fc3f52b3ed0b" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_ba27cef5b8b2b1a756e06ebcc5" ON "audit_log" ("at") `);
        await queryRunner.query(`CREATE INDEX "IDX_cb11bd5b662431ea0ac455a27d" ON "audit_log" ("user_id") `);
        await queryRunner.query(`CREATE INDEX "IDX_40c0e9a60edcd0f680b0e94b60" ON "audit_log" ("entity", "entity_id") `);
        await queryRunner.query(`CREATE TABLE "settings" ("key" character varying NOT NULL, "value" jsonb NOT NULL, "updated_by" uuid, "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_c8639b7626fa94ba8265628f214" PRIMARY KEY ("key"))`);
        await queryRunner.query(`CREATE TABLE "import_jobs" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "type" character varying(30) NOT NULL, "file_name" character varying NOT NULL, "status" character varying(12) NOT NULL, "cutoff_date" date, "rows_total" integer NOT NULL, "errors" jsonb NOT NULL DEFAULT '[]', "rows" jsonb NOT NULL DEFAULT '[]', "result" jsonb, "created_by" uuid NOT NULL, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "committed_at" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_4d206c602f173f98e4bb85819a3" PRIMARY KEY ("id"))`);
        await queryRunner.query(`ALTER TABLE "users" ADD CONSTRAINT "FK_a2cecd1a3531c0b041e29ba46e1" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP SEQUENCE IF EXISTS shop_code_seq`);
        await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT "FK_a2cecd1a3531c0b041e29ba46e1"`);
        await queryRunner.query(`DROP TABLE "import_jobs"`);
        await queryRunner.query(`DROP TABLE "settings"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_40c0e9a60edcd0f680b0e94b60"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_cb11bd5b662431ea0ac455a27d"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_ba27cef5b8b2b1a756e06ebcc5"`);
        await queryRunner.query(`DROP TABLE "audit_log"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_b063d74ca7fbfe6e3ecaef9617"`);
        await queryRunner.query(`DROP INDEX "public"."uq_ledger_opening"`);
        await queryRunner.query(`DROP TABLE "ledger_entries"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_e19b4d35c530ecf91787523fd9"`);
        await queryRunner.query(`DROP TABLE "product_prices"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_7cfc24d6c24f0ec91294003d6b"`);
        await queryRunner.query(`DROP TABLE "products"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_d6e15d79974eb36b6781db858a"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_db878a529b64e636fa22536eb0"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_da5c5ea63faff39450f03e9b06"`);
        await queryRunner.query(`DROP TABLE "shops"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_14d085bcf581c807408bc109a5"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_f892e932dcf096d9c2aac42c26"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_2dcb4bedf9ee45b3bbb10ce16c"`);
        await queryRunner.query(`DROP TABLE "routes"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_da8782b92086de0e536bd2c013"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_4b1700f5a0d217843648dc5d1b"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_b05620b777f3d0af6d0c6b4175"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_49d4b09383751e0af1646bdb88"`);
        await queryRunner.query(`DROP TABLE "distributors"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_31b63efe71ee2113a5c83b9177"`);
        await queryRunner.query(`DROP TABLE "depots"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_86b75386fa58bba36cce8754fe"`);
        await queryRunner.query(`DROP TABLE "zones"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_0be384894b8949610f7915d19b"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_085d540d9f418cfbdc7bd55bb1"`);
        await queryRunner.query(`DROP TABLE "sessions"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_c11e8dd1ff625b158b0c160e4e"`);
        await queryRunner.query(`DROP TABLE "devices"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_fe0bb3f6520ee0469504521e71"`);
        await queryRunner.query(`DROP TABLE "users"`);
        await queryRunner.query(`DROP TABLE "roles"`);
    }

}
