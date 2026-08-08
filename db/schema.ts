import {
  integer,
  index,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const users = sqliteTable(
  "users",
  {
    id: text("id").primaryKey(),
    username: text("username").notNull(),
    passwordHash: text("password_hash").notNull(),
    passwordSalt: text("password_salt").notNull(),
    role: text("role").notNull().default("user"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [uniqueIndex("users_username_idx").on(table.username)],
);

export const resourceRecords = sqliteTable(
  "resource_records",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id").notNull(),
    resourceId: text("resource_id").notNull(),
    note: text("note").notNull().default(""),
    accountEncrypted: text("account_encrypted").notNull().default(""),
    passwordEncrypted: text("password_encrypted").notNull().default(""),
    subscriptionAccount: text("subscription_account").notNull().default(""),
    paymentMethod: text("payment_method").notNull().default(""),
    subscriptionCycle: text("subscription_cycle").notNull().default(""),
    isLongTerm: integer("is_long_term", { mode: "boolean" })
      .notNull()
      .default(false),
    autoRenew: integer("auto_renew", { mode: "boolean" })
      .notNull()
      .default(false),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("resource_records_owner_resource_idx").on(
      table.ownerId,
      table.resourceId,
    ),
    index("resource_records_owner_idx").on(table.ownerId),
  ],
);

export const resourceItems = sqliteTable(
  "resource_items",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id").notNull(),
    category: text("category").notNull(),
    name: text("name").notNull(),
    provider: text("provider").notNull().default(""),
    typeLabel: text("type_label").notNull().default(""),
    status: text("status").notNull().default("active"),
    primaryLabel: text("primary_label").notNull().default(""),
    primaryValue: text("primary_value").notNull().default(""),
    secondaryLabel: text("secondary_label").notNull().default(""),
    secondaryValue: text("secondary_value").notNull().default(""),
    priceLabel: text("price_label").notNull().default(""),
    purchaseUrl: text("purchase_url").notNull().default(""),
    note: text("note").notNull().default(""),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    index("resource_items_owner_category_idx").on(
      table.ownerId,
      table.category,
    ),
  ],
);

export const resourceArchives = sqliteTable(
  "resource_archives",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id").notNull(),
    resourceId: text("resource_id").notNull(),
    archivedAt: text("archived_at").notNull(),
  },
  (table) => [
    uniqueIndex("resource_archives_owner_resource_idx").on(
      table.ownerId,
      table.resourceId,
    ),
  ],
);

export const trafficSamples = sqliteTable(
  "traffic_samples",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    ownerId: text("owner_id").notNull(),
    source: text("source").notNull(),
    usedMb: integer("used_mb"),
    remainingMb: integer("remaining_mb"),
    usedBytes: integer("used_bytes"),
    remainingBytes: integer("remaining_bytes"),
    minuteKey: text("minute_key").notNull(),
    recordedAt: text("recorded_at").notNull(),
  },
  (table) => [
    uniqueIndex("traffic_samples_owner_source_minute_idx").on(
      table.ownerId,
      table.source,
      table.minuteKey,
    ),
    index("traffic_samples_owner_recorded_at_idx").on(
      table.ownerId,
      table.recordedAt,
    ),
  ],
);

export const trafficCache = sqliteTable("traffic_cache", {
  id: text("id").primaryKey(),
  ownerId: text("owner_id").notNull(),
  payload: text("payload").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const vpsAgents = sqliteTable(
  "vps_agents",
  {
    vpsId: text("vps_id").primaryKey(),
    ownerId: text("owner_id").notNull(),
    tokenHash: text("token_hash").notNull(),
    createdAt: text("created_at").notNull(),
    lastSeenAt: text("last_seen_at"),
  },
  (table) => [uniqueIndex("vps_agents_owner_idx").on(table.ownerId)],
);

export const vpsTelemetry = sqliteTable(
  "vps_telemetry",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    vpsId: text("vps_id").notNull(),
    rxBytes: integer("rx_bytes").notNull(),
    txBytes: integer("tx_bytes").notNull(),
    cpuPermille: integer("cpu_permille").notNull(),
    memoryPermille: integer("memory_permille").notNull(),
    diskPermille: integer("disk_permille").notNull(),
    uptimeSeconds: integer("uptime_seconds").notNull(),
    recordedAt: text("recorded_at").notNull(),
  },
  (table) => [
    index("vps_telemetry_vps_recorded_at_idx").on(
      table.vpsId,
      table.recordedAt,
    ),
  ],
);

export const proxyProfiles = sqliteTable(
  "proxy_profiles",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id").notNull(),
    providerId: text("provider_id").notNull(),
    protocol: text("protocol").notNull().default("http"),
    host: text("host").notNull(),
    port: integer("port").notNull(),
    usernameEncrypted: text("username_encrypted").notNull().default(""),
    passwordEncrypted: text("password_encrypted").notNull().default(""),
    sessionNote: text("session_note").notNull().default(""),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("proxy_profiles_owner_provider_idx").on(
      table.ownerId,
      table.providerId,
    ),
  ],
);

/* The original import payload may contain credentials or private keys. It is
   encrypted at rest and deliberately has no browser endpoint that returns the
   raw value. The visible resource card remains the cross-device catalogue. */
export const connectionImports = sqliteTable(
  "connection_imports",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id").notNull(),
    resourceId: text("resource_id").notNull(),
    format: text("format").notNull(),
    payloadEncrypted: text("payload_encrypted").notNull().default(""),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("connection_imports_owner_resource_idx").on(
      table.ownerId,
      table.resourceId,
    ),
    index("connection_imports_owner_updated_idx").on(
      table.ownerId,
      table.updatedAt,
    ),
  ],
);

export const proxyCheckJobs = sqliteTable(
  "proxy_check_jobs",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id").notNull(),
    vpsId: text("vps_id").notNull(),
    providerId: text("provider_id").notNull(),
    mode: text("mode").notNull().default("proxy"),
    status: text("status").notNull().default("pending"),
    resultJson: text("result_json").notNull().default(""),
    error: text("error").notNull().default(""),
    bytesUsed: integer("bytes_used").notNull().default(0),
    createdAt: text("created_at").notNull(),
    startedAt: text("started_at"),
    completedAt: text("completed_at"),
  },
  (table) => [
    index("proxy_check_jobs_owner_created_at_idx").on(
      table.ownerId,
      table.createdAt,
    ),
    index("proxy_check_jobs_vps_status_idx").on(table.vpsId, table.status),
  ],
);

export const networkDiagnosticJobs = sqliteTable(
  "network_diagnostic_jobs",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id").notNull(),
    vpsId: text("vps_id").notNull(),
    targetId: text("target_id").notNull(),
    connectionMode: text("connection_mode").notNull().default("direct"),
    kind: text("kind").notNull().default("speed"),
    testMode: text("test_mode").notNull().default("quick"),
    status: text("status").notNull().default("pending"),
    progress: integer("progress").notNull().default(0),
    stage: text("stage").notNull().default("等待 VPS 领取任务"),
    resultJson: text("result_json").notNull().default(""),
    error: text("error").notNull().default(""),
    bytesUsed: integer("bytes_used").notNull().default(0),
    createdAt: text("created_at").notNull(),
    startedAt: text("started_at"),
    heartbeatAt: text("heartbeat_at"),
    completedAt: text("completed_at"),
  },
  (table) => [
    index("network_diagnostic_jobs_owner_created_at_idx").on(
      table.ownerId,
      table.createdAt,
    ),
    index("network_diagnostic_jobs_vps_status_idx").on(
      table.vpsId,
      table.status,
    ),
    index("network_diagnostic_jobs_owner_target_idx").on(
      table.ownerId,
      table.targetId,
    ),
  ],
);

export const billingEntries = sqliteTable(
  "billing_entries",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id").notNull(),
    resourceId: text("resource_id").notNull().default(""),
    category: text("category").notNull(),
    provider: text("provider").notNull().default(""),
    productName: text("product_name").notNull(),
    amountMinor: integer("amount_minor").notNull(),
    currency: text("currency").notNull(),
    trafficMb: integer("traffic_mb"),
    billingCycle: text("billing_cycle").notNull().default("one_time"),
    paymentMethod: text("payment_method").notNull().default(""),
    purchasedAt: text("purchased_at").notNull(),
    startsAt: text("starts_at"),
    expiresAt: text("expires_at"),
    autoRenew: integer("auto_renew", { mode: "boolean" })
      .notNull()
      .default(false),
    note: text("note").notNull().default(""),
    archivedAt: text("archived_at"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    index("billing_entries_owner_purchased_at_idx").on(
      table.ownerId,
      table.purchasedAt,
    ),
    index("billing_entries_owner_expires_at_idx").on(
      table.ownerId,
      table.expiresAt,
    ),
    index("billing_entries_owner_resource_idx").on(
      table.ownerId,
      table.resourceId,
    ),
  ],
);

export const trafficProtectionPolicies = sqliteTable(
  "traffic_protection_policies",
  {
    id: text("id").primaryKey(),
    ownerId: text("owner_id").notNull(),
    resourceId: text("resource_id").notNull(),
    mode: text("mode").notNull().default("guarded"),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    sessionLimitMb: integer("session_limit_mb"),
    dailyLimitMb: integer("daily_limit_mb"),
    packageLimitMb: integer("package_limit_mb"),
    warningThresholds: text("warning_thresholds")
      .notNull()
      .default("50,80,95"),
    hardStop: integer("hard_stop", { mode: "boolean" })
      .notNull()
      .default(true),
    updatedAt: text("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("traffic_protection_owner_resource_idx").on(
      table.ownerId,
      table.resourceId,
    ),
  ],
);
