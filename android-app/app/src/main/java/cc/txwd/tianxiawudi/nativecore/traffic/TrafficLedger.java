package cc.txwd.tianxiawudi.nativecore.traffic;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.DatabaseUtils;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import java.util.ArrayList;
import java.util.List;

/**
 * Local byte ledger for independent accounting.
 *
 * <p>The backend should record bytes at the TUN/packet-forwarder boundary. Provider-side totals
 * belong in a separate cloud ledger; comparing the two is meaningful only when they are not
 * silently merged.</p>
 */
public final class TrafficLedger extends SQLiteOpenHelper {
    private static final String DATABASE_NAME = "tianxia_traffic.db";
    private static final int DATABASE_VERSION = 2;
    private static final long BUCKET_MILLIS = 60_000L;

    public TrafficLedger(Context context) {
        super(context, DATABASE_NAME, null, DATABASE_VERSION);
        setWriteAheadLoggingEnabled(true);
    }

    @Override
    public void onConfigure(SQLiteDatabase database) {
        database.setForeignKeyConstraintsEnabled(true);
    }

    @Override
    public void onCreate(SQLiteDatabase database) {
        database.execSQL(
                "CREATE TABLE proxy_sessions ("
                        + "id INTEGER PRIMARY KEY AUTOINCREMENT,"
                        + "profile_id TEXT NOT NULL,"
                        + "started_at INTEGER NOT NULL,"
                        + "ended_at INTEGER,"
                        + "final_state TEXT,"
                        + "error_code TEXT,"
                        + "tx_bytes INTEGER NOT NULL DEFAULT 0,"
                        + "rx_bytes INTEGER NOT NULL DEFAULT 0"
                        + ")"
        );
        database.execSQL(
                "CREATE INDEX proxy_sessions_profile_time "
                        + "ON proxy_sessions(profile_id, started_at)"
        );
        database.execSQL(
                "CREATE TABLE traffic_buckets ("
                        + "id INTEGER PRIMARY KEY AUTOINCREMENT,"
                        + "session_id INTEGER NOT NULL,"
                        + "bucket_start INTEGER NOT NULL,"
                        + "package_name TEXT NOT NULL,"
                        + "category TEXT NOT NULL,"
                        + "attribution_quality TEXT NOT NULL,"
                        + "tx_bytes INTEGER NOT NULL DEFAULT 0,"
                        + "rx_bytes INTEGER NOT NULL DEFAULT 0,"
                        + "FOREIGN KEY(session_id) REFERENCES proxy_sessions(id) ON DELETE CASCADE,"
                        + "UNIQUE(session_id, bucket_start, package_name, category, "
                        + "attribution_quality)"
                        + ")"
        );
        database.execSQL(
                "CREATE INDEX traffic_buckets_time "
                        + "ON traffic_buckets(bucket_start)"
        );
        database.execSQL(
                "CREATE INDEX traffic_buckets_package_time "
                        + "ON traffic_buckets(package_name, bucket_start)"
        );
        createFlowObservationsTable(database);
    }

    @Override
    public void onUpgrade(SQLiteDatabase database, int oldVersion, int newVersion) {
        if (oldVersion < 2 && newVersion >= 2) {
            createFlowObservationsTable(database);
            return;
        }
        throw new IllegalStateException(
                "No destructive traffic database migration is allowed: "
                        + oldVersion
                        + " -> "
                        + newVersion
        );
    }

    public long beginSession(String profileId, long startedAt) {
        ContentValues values = new ContentValues();
        values.put("profile_id", requireText(profileId, "profileId"));
        values.put("started_at", startedAt);
        return getWritableDatabase().insertOrThrow("proxy_sessions", null, values);
    }

    public void finishSession(
            long sessionId,
            long endedAt,
            String finalState,
            String errorCode,
            TrafficTotals totals
    ) {
        ContentValues values = new ContentValues();
        values.put("ended_at", endedAt);
        values.put("final_state", safe(finalState));
        values.put("error_code", safe(errorCode));
        values.put("tx_bytes", totals.getTransmittedBytes());
        values.put("rx_bytes", totals.getReceivedBytes());
        getWritableDatabase().update(
                "proxy_sessions",
                values,
                "id = ?",
                new String[]{String.valueOf(sessionId)}
        );
    }

    public void record(
            long sessionId,
            long timestamp,
            String packageName,
            TrafficCategory category,
            AttributionQuality attributionQuality,
            long transmittedBytes,
            long receivedBytes
    ) {
        if (transmittedBytes < 0 || receivedBytes < 0) {
            throw new IllegalArgumentException("Traffic byte deltas must not be negative");
        }
        if (transmittedBytes == 0 && receivedBytes == 0) {
            return;
        }

        long bucketStart = timestamp - Math.floorMod(timestamp, BUCKET_MILLIS);
        String normalizedPackage = safe(packageName).trim();
        if (normalizedPackage.isEmpty()) {
            normalizedPackage = "unknown";
        }

        SQLiteDatabase database = getWritableDatabase();
        database.beginTransaction();
        try {
            database.execSQL(
                    "UPDATE traffic_buckets "
                            + "SET tx_bytes = tx_bytes + ?, rx_bytes = rx_bytes + ? "
                            + "WHERE session_id = ? AND bucket_start = ? "
                            + "AND package_name = ? AND category = ? "
                            + "AND attribution_quality = ?",
                    new Object[]{
                            transmittedBytes,
                            receivedBytes,
                            sessionId,
                            bucketStart,
                            normalizedPackage,
                            category.name(),
                            attributionQuality.name()
                    }
            );
            long changed = DatabaseUtils.longForQuery(
                    database,
                    "SELECT changes()",
                    null
            );
            if (changed == 0) {
                ContentValues values = new ContentValues();
                values.put("session_id", sessionId);
                values.put("bucket_start", bucketStart);
                values.put("package_name", normalizedPackage);
                values.put("category", category.name());
                values.put("attribution_quality", attributionQuality.name());
                values.put("tx_bytes", transmittedBytes);
                values.put("rx_bytes", receivedBytes);
                database.insertOrThrow("traffic_buckets", null, values);
            }
            database.setTransactionSuccessful();
        } finally {
            database.endTransaction();
        }
    }

    /**
     * Records a VPN-observed connection, not a byte allocation. Only the active VPN service can
     * ask Android for this ownership information, so it remains local to the device ledger.
     */
    public void recordFlow(
            long sessionId,
            long observedAt,
            String applicationLabel,
            String protocol,
            String destinationAddress,
            int destinationPort
    ) {
        if (sessionId < 0 || destinationPort < 1 || destinationPort > 65_535) {
            return;
        }
        String destination = safe(destinationAddress).trim();
        if (destination.isEmpty() || destination.length() > 80) {
            return;
        }
        String application = safe(applicationLabel).trim();
        if (application.isEmpty()) application = "未知应用";
        if (application.length() > 120) application = application.substring(0, 120);
        String normalizedProtocol = safe(protocol).trim().toUpperCase();
        if (normalizedProtocol.isEmpty()) normalizedProtocol = "IP";
        if (normalizedProtocol.length() > 12) {
            normalizedProtocol = normalizedProtocol.substring(0, 12);
        }

        long bucketStart = observedAt - Math.floorMod(observedAt, BUCKET_MILLIS);
        SQLiteDatabase database = getWritableDatabase();
        database.beginTransaction();
        try {
            database.execSQL(
                    "UPDATE flow_observations "
                            + "SET observations = observations + 1, last_observed_at = ? "
                            + "WHERE session_id = ? AND bucket_start = ? "
                            + "AND application_label = ? AND protocol = ? "
                            + "AND destination_address = ? AND destination_port = ?",
                    new Object[]{
                            observedAt,
                            sessionId,
                            bucketStart,
                            application,
                            normalizedProtocol,
                            destination,
                            destinationPort
                    }
            );
            long changed = DatabaseUtils.longForQuery(database, "SELECT changes()", null);
            if (changed == 0) {
                ContentValues values = new ContentValues();
                values.put("session_id", sessionId);
                values.put("bucket_start", bucketStart);
                values.put("last_observed_at", observedAt);
                values.put("application_label", application);
                values.put("protocol", normalizedProtocol);
                values.put("destination_address", destination);
                values.put("destination_port", destinationPort);
                values.put("observations", 1);
                database.insertOrThrow("flow_observations", null, values);
            }
            database.setTransactionSuccessful();
        } finally {
            database.endTransaction();
        }
    }

    public TrafficTotals totalsForSession(long sessionId) {
        return readTotals(
                "SELECT COALESCE(SUM(tx_bytes), 0), COALESCE(SUM(rx_bytes), 0) "
                        + "FROM traffic_buckets WHERE session_id = ?",
                new String[]{String.valueOf(sessionId)}
        );
    }

    public TrafficTotals totalsBetween(long fromInclusive, long toExclusive) {
        if (toExclusive < fromInclusive) {
            throw new IllegalArgumentException("Traffic time range is reversed");
        }
        return readTotals(
                "SELECT COALESCE(SUM(tx_bytes), 0), COALESCE(SUM(rx_bytes), 0) "
                        + "FROM traffic_buckets "
                        + "WHERE bucket_start >= ? AND bucket_start < ?",
                new String[]{String.valueOf(fromInclusive), String.valueOf(toExclusive)}
        );
    }

    public TrafficTotals totalsForProfile(String profileId) {
        return readTotals(
                "SELECT COALESCE(SUM(b.tx_bytes), 0), COALESCE(SUM(b.rx_bytes), 0) "
                        + "FROM traffic_buckets b "
                        + "INNER JOIN proxy_sessions s ON s.id = b.session_id "
                        + "WHERE s.profile_id = ?",
                new String[]{requireText(profileId, "profileId")}
        );
    }

    public TrafficTotals totalsForProfileBetween(
            String profileId,
            long fromInclusive,
            long toExclusive
    ) {
        if (toExclusive < fromInclusive) {
            throw new IllegalArgumentException("Traffic time range is reversed");
        }
        return readTotals(
                "SELECT COALESCE(SUM(b.tx_bytes), 0), COALESCE(SUM(b.rx_bytes), 0) "
                        + "FROM traffic_buckets b "
                        + "INNER JOIN proxy_sessions s ON s.id = b.session_id "
                        + "WHERE s.profile_id = ? "
                        + "AND b.bucket_start >= ? AND b.bucket_start < ?",
                new String[]{
                        requireText(profileId, "profileId"),
                        String.valueOf(fromInclusive),
                        String.valueOf(toExclusive)
                }
        );
    }

    public List<FlowSummary> topFlowsForProfileBetween(
            String profileId,
            long fromInclusive,
            long toExclusive,
            int maxRows
    ) {
        if (toExclusive < fromInclusive) {
            throw new IllegalArgumentException("Traffic time range is reversed");
        }
        int limit = Math.max(1, Math.min(maxRows, 20));
        String sql = "SELECT f.application_label, f.protocol, f.destination_address, "
                + "f.destination_port, SUM(f.observations), MAX(f.last_observed_at) "
                + "FROM flow_observations f "
                + "INNER JOIN proxy_sessions s ON s.id = f.session_id "
                + "WHERE s.profile_id = ? AND f.bucket_start >= ? AND f.bucket_start < ? "
                + "GROUP BY f.application_label, f.protocol, f.destination_address, "
                + "f.destination_port "
                + "ORDER BY MAX(f.last_observed_at) DESC, SUM(f.observations) DESC "
                + "LIMIT ?";
        List<FlowSummary> results = new ArrayList<>();
        try (Cursor cursor = getReadableDatabase().rawQuery(
                sql,
                new String[]{
                        requireText(profileId, "profileId"),
                        String.valueOf(fromInclusive),
                        String.valueOf(toExclusive),
                        String.valueOf(limit)
                }
        )) {
            while (cursor.moveToNext()) {
                results.add(new FlowSummary(
                        cursor.getString(0),
                        cursor.getString(1),
                        cursor.getString(2),
                        cursor.getInt(3),
                        cursor.getLong(4),
                        cursor.getLong(5)
                ));
            }
        }
        return results;
    }

    private TrafficTotals readTotals(String sql, String[] arguments) {
        try (Cursor cursor = getReadableDatabase().rawQuery(sql, arguments)) {
            if (!cursor.moveToFirst()) {
                return TrafficTotals.ZERO;
            }
            return new TrafficTotals(cursor.getLong(0), cursor.getLong(1));
        }
    }

    private static void createFlowObservationsTable(SQLiteDatabase database) {
        database.execSQL(
                "CREATE TABLE IF NOT EXISTS flow_observations ("
                        + "id INTEGER PRIMARY KEY AUTOINCREMENT,"
                        + "session_id INTEGER NOT NULL,"
                        + "bucket_start INTEGER NOT NULL,"
                        + "last_observed_at INTEGER NOT NULL,"
                        + "application_label TEXT NOT NULL,"
                        + "protocol TEXT NOT NULL,"
                        + "destination_address TEXT NOT NULL,"
                        + "destination_port INTEGER NOT NULL,"
                        + "observations INTEGER NOT NULL DEFAULT 1,"
                        + "FOREIGN KEY(session_id) REFERENCES proxy_sessions(id) ON DELETE CASCADE,"
                        + "UNIQUE(session_id, bucket_start, application_label, protocol, "
                        + "destination_address, destination_port)"
                        + ")"
        );
        database.execSQL(
                "CREATE INDEX IF NOT EXISTS flow_observations_profile_time "
                        + "ON flow_observations(session_id, bucket_start)"
        );
    }

    private static String requireText(String value, String name) {
        String normalized = safe(value).trim();
        if (normalized.isEmpty()) {
            throw new IllegalArgumentException(name + " is required");
        }
        return normalized;
    }

    private static String safe(String value) {
        return value == null ? "" : value;
    }
}
