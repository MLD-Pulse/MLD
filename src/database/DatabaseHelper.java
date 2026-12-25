package database;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.Statement;
import java.sql.SQLException;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.util.Map;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.security.SecureRandom;

public class DatabaseHelper {

    // --- PostgreSQL Database Configuration ---
    private static final String HOST = System.getenv("DB_HOST") != null ? System.getenv("DB_HOST") : "localhost";
    private static final String PORT = System.getenv("DB_PORT") != null ? System.getenv("DB_PORT") : "5432";
    private static final String DB_NAME = System.getenv("DB_NAME") != null ? System.getenv("DB_NAME") : "MLD_DB";
    private static final String USER = System.getenv("DB_USER") != null ? System.getenv("DB_USER") : "postgres";
    private static final String PASSWORD = System.getenv("DB_PASS") != null ? System.getenv("DB_PASS") : "";

    private static boolean postgresAvailable = false;
    private static boolean isDbChecked = false;

    // --- In-Memory Fallback Storage ---
    public static class UserRecord {
        public int userId;
        public String name;
        public String email;
        public String password;
        public String role;
        public int orgId;

        public UserRecord(int userId, String name, String email, String password, String role, int orgId) {
            this.userId = userId;
            this.name = name;
            this.email = email;
            this.password = password;
            this.role = role;
            this.orgId = orgId;
        }
    }

    public static class OrgRecord {
        public int orgId;
        public String orgName;
        public String orgCode;

        public OrgRecord(int orgId, String orgName, String orgCode) {
            this.orgId = orgId;
            this.orgName = orgName;
            this.orgCode = orgCode;
        }
    }

    private static final Map<String, OrgRecord> orgsByCode = new ConcurrentHashMap<>();
    private static final Map<Integer, OrgRecord> orgsById = new ConcurrentHashMap<>();
    private static final Map<String, UserRecord> usersByEmail = new ConcurrentHashMap<>();
    private static final Map<Integer, UserRecord> usersById = new ConcurrentHashMap<>();
    private static final Map<String, Integer> devicesToUserId = new ConcurrentHashMap<>();
    private static final Map<String, Integer> devicesToOrgId = new ConcurrentHashMap<>();
    private static final Map<String, String> devicesToRole = new ConcurrentHashMap<>();
    private static final Map<String, String> activeSessions = new ConcurrentHashMap<>();
    private static final Map<Integer, List<String>> pendingInvites = new ConcurrentHashMap<>();

    private static int nextOrgId = 1;
    private static int nextUserId = 1;

    private static long lastFailedConnectTime = 0;

    public static Connection connect() {
        if (isDbChecked && !postgresAvailable && System.currentTimeMillis() - lastFailedConnectTime < 10000) {
            return null;
        }
        try {
            DriverManager.setLoginTimeout(15);
            String rawUrl = System.getenv("DATABASE_URL");
            if (rawUrl != null)
                rawUrl = rawUrl.trim();
            Connection conn;
            if (rawUrl != null && !rawUrl.isEmpty()) {
                String dbUser = null;
                String dbPass = null;
                String jdbcUrl = rawUrl;

                if (rawUrl.startsWith("postgres://") || rawUrl.startsWith("postgresql://")) {
                    String clean = rawUrl.substring(rawUrl.indexOf("://") + 3);
                    int atIndex = clean.lastIndexOf('@');
                    if (atIndex != -1) {
                        String userInfo = clean.substring(0, atIndex);
                        String hostInfo = clean.substring(atIndex + 1);
                        int colonIndex = userInfo.indexOf(':');
                        if (colonIndex != -1) {
                            dbUser = userInfo.substring(0, colonIndex);
                            dbPass = userInfo.substring(colonIndex + 1);
                        } else {
                            dbUser = userInfo;
                        }
                        try {
                            if (dbUser != null)
                                dbUser = java.net.URLDecoder.decode(dbUser, java.nio.charset.StandardCharsets.UTF_8);
                            if (dbPass != null)
                                dbPass = java.net.URLDecoder.decode(dbPass, java.nio.charset.StandardCharsets.UTF_8);
                        } catch (Exception ignored) {
                        }
                        jdbcUrl = "jdbc:postgresql://" + hostInfo;
                    } else {
                        jdbcUrl = "jdbc:postgresql://" + clean;
                    }
                }

                if (!jdbcUrl.startsWith("jdbc:postgresql://")) {
                    jdbcUrl = "jdbc:postgresql://" + jdbcUrl;
                }

                if (!jdbcUrl.contains("sslmode=")) {
                    jdbcUrl += (jdbcUrl.contains("?") ? "&" : "?") + "sslmode=require";
                }

                if (jdbcUrl.contains(":6543") && !jdbcUrl.contains("prepareThreshold=")) {
                    jdbcUrl += "&prepareThreshold=0";
                }

                if (!jdbcUrl.contains("sslfactory=")) {
                    jdbcUrl += "&sslfactory=org.postgresql.ssl.NonValidatingFactory";
                }

                if (!jdbcUrl.contains("tcpKeepAlive=")) {
                    jdbcUrl += "&tcpKeepAlive=true";
                }

                if (dbUser != null && dbPass != null) {
                    conn = DriverManager.getConnection(jdbcUrl, dbUser, dbPass);
                } else {
                    conn = DriverManager.getConnection(jdbcUrl);
                }
            } else {
                conn = DriverManager.getConnection("jdbc:postgresql://" + HOST + ":" + PORT + "/" + DB_NAME
                        + "?sslmode=require&sslfactory=org.postgresql.ssl.NonValidatingFactory&tcpKeepAlive=true", USER,
                        PASSWORD);
            }
            postgresAvailable = true;
            isDbChecked = true;
            return conn;
        } catch (SQLException e) {
            lastFailedConnectTime = System.currentTimeMillis();
            if (!isDbChecked) {
                System.err.println("[Database Connection Warning] PostgreSQL connection failed: " + e.getMessage()
                        + ". Using fallback mode.");
            }
            postgresAvailable = false;
            isDbChecked = true;
            return null;
        }
    }

    public static void initializeDatabase() {
        Connection conn = connect();
        if (conn == null) {
            System.out.println(
                    "[Database] PostgreSQL server not connected. Running with high-performance In-Memory DB mode.");
            seedDefaultAccounts();
            return;
        }

        String createOrganizationsTable = "CREATE TABLE IF NOT EXISTS organizations ("
                + " org_id SERIAL PRIMARY KEY,"
                + " org_name VARCHAR(255) NOT NULL,"
                + " org_code VARCHAR(20) UNIQUE NOT NULL,"
                + " created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP"
                + ");";

        String createUsersTable = "CREATE TABLE IF NOT EXISTS users ("
                + " user_id SERIAL PRIMARY KEY,"
                + " name VARCHAR(255) NOT NULL,"
                + " email VARCHAR(255) UNIQUE NOT NULL,"
                + " password VARCHAR(255) NOT NULL,"
                + " role VARCHAR(50) NOT NULL,"
                + " org_id INTEGER,"
                + " FOREIGN KEY(org_id) REFERENCES organizations(org_id)"
                + ");";

        String createDevicesTable = "CREATE TABLE IF NOT EXISTS devices ("
                + " device_uuid VARCHAR(255) PRIMARY KEY,"
                + " user_id INTEGER,"
                + " FOREIGN KEY(user_id) REFERENCES users(user_id)"
                + ");";

        String createSessionsTable = "CREATE TABLE IF NOT EXISTS sessions ("
                + " session_id SERIAL PRIMARY KEY,"
                + " session_code VARCHAR(20) UNIQUE NOT NULL,"
                + " created_by INTEGER,"
                + " org_id INTEGER,"
                + " created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,"
                + " status VARCHAR(20) DEFAULT 'ACTIVE',"
                + " expires_at TIMESTAMP,"
                + " FOREIGN KEY(created_by) REFERENCES users(user_id),"
                + " FOREIGN KEY(org_id) REFERENCES organizations(org_id)"
                + ");";

        String createEngagementLogsTable = "CREATE TABLE IF NOT EXISTS engagement_logs ("
                + " log_id SERIAL PRIMARY KEY,"
                + " session_code VARCHAR(20),"
                + " device_uuid VARCHAR(255),"
                + " score REAL,"
                + " status VARCHAR(50),"
                + " total_checks INTEGER,"
                + " focused_checks INTEGER,"
                + " webcam_active BOOLEAN DEFAULT FALSE,"
                + " timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,"
                + " timeline TEXT,"
                + " is_live BOOLEAN DEFAULT FALSE,"
                + " FOREIGN KEY(device_uuid) REFERENCES devices(device_uuid),"
                + " FOREIGN KEY(session_code) REFERENCES sessions(session_code)"
                + ");";

        String createSessionInvitesTable = "CREATE TABLE IF NOT EXISTS session_invites ("
                + " invite_id SERIAL PRIMARY KEY,"
                + " session_code VARCHAR(20),"
                + " user_id INTEGER,"
                + " status VARCHAR(20) DEFAULT 'PENDING',"
                + " created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,"
                + " FOREIGN KEY(user_id) REFERENCES users(user_id)"
                + ");";

        String createNotificationsTable = "CREATE TABLE IF NOT EXISTS notifications ("
                + " notification_id SERIAL PRIMARY KEY,"
                + " user_id INTEGER,"
                + " message TEXT,"
                + " created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,"
                + " FOREIGN KEY(user_id) REFERENCES users(user_id)"
                + ");";

        try (Statement stmt = conn.createStatement()) {
            stmt.execute(createOrganizationsTable);
            stmt.execute(createUsersTable);
            stmt.execute(createDevicesTable);
            stmt.execute(createSessionsTable);
            stmt.execute(createEngagementLogsTable);
            stmt.execute(createSessionInvitesTable);
            stmt.execute(createNotificationsTable);
            // Add last_heartbeat column if it doesn't exist (safe migration)
            stmt.execute("ALTER TABLE devices ADD COLUMN IF NOT EXISTS last_heartbeat TIMESTAMP;");
            System.out.println("[Database] PostgreSQL tables initialized and ready for user registration.");
        } catch (SQLException e) {
            System.err.println("PostgreSQL initialization failed: " + e.getMessage());
        } finally {
            try {
                conn.close();
            } catch (Exception ignored) {
            }
        }

        seedDefaultAccounts();
    }

    /**
     * Persist agent heartbeat to DB so connection status survives server restarts.
     */
    public static void updateAgentHeartbeat(String deviceUuid) {
        if (deviceUuid == null || deviceUuid.isEmpty())
            return;
        Connection conn = connect();
        if (conn == null)
            return;
        try (PreparedStatement ps = conn.prepareStatement(
                "UPDATE devices SET last_heartbeat = NOW() WHERE device_uuid = ?")) {
            ps.setString(1, deviceUuid.toLowerCase().trim());
            ps.executeUpdate();
        } catch (SQLException e) {
            System.err.println("[Heartbeat DB Error] " + e.getMessage());
        } finally {
            try {
                conn.close();
            } catch (Exception ignored) {
            }
        }
    }

    /** Returns epoch ms of last heartbeat for this device UUID, or -1 if never. */
    public static long getAgentLastHeartbeat(String deviceUuid) {
        if (deviceUuid == null || deviceUuid.isEmpty())
            return -1;
        Connection conn = connect();
        if (conn == null)
            return -1;
        try (PreparedStatement ps = conn.prepareStatement(
                "SELECT EXTRACT(EPOCH FROM last_heartbeat) * 1000 AS ms FROM devices WHERE device_uuid = ? AND last_heartbeat IS NOT NULL")) {
            ps.setString(1, deviceUuid.toLowerCase().trim());
            ResultSet rs = ps.executeQuery();
            if (rs.next())
                return rs.getLong("ms");
        } catch (SQLException e) {
            System.err.println("[Heartbeat Query Error] " + e.getMessage());
        } finally {
            try {
                conn.close();
            } catch (Exception ignored) {
            }
        }
        return -1;
    }

    /**
     * Returns epoch ms of last heartbeat for ANY device belonging to the same user
     * as the provided UUID
     */
    public static long getAnyDeviceLastHeartbeat(String webUuid) {
        if (webUuid == null || webUuid.isEmpty())
            return -1;
        Connection conn = connect();
        if (conn == null) {
            // Fallback to in-memory check
            Integer uid = devicesToUserId.get(webUuid);
            if (uid != null) {
                // Not ideal, but hard to map backwards without iterating
            }
            return -1;
        }
        try {
            // Find the user_id for this uuid, then find the max heartbeat of any device for
            // that user
            String sql = "SELECT EXTRACT(EPOCH FROM MAX(d2.last_heartbeat)) * 1000 AS ms " +
                    "FROM devices d1 " +
                    "JOIN devices d2 ON d1.user_id = d2.user_id " +
                    "WHERE d1.device_uuid = ? AND d2.last_heartbeat IS NOT NULL";
            try (PreparedStatement ps = conn.prepareStatement(sql)) {
                ps.setString(1, webUuid.toLowerCase().trim());
                ResultSet rs = ps.executeQuery();
                if (rs.next()) {
                    long ms = rs.getLong("ms");
                    if (!rs.wasNull())
                        return ms;
                }
            }
        } catch (SQLException e) {
            System.err.println("[AnyDeviceHeartbeat Error] " + e.getMessage());
        } finally {
            try {
                conn.close();
            } catch (Exception ignored) {
            }
        }
        return -1;
    }

    private static boolean isDatabaseConfigured() {
        String url = System.getenv("DATABASE_URL");
        return (url != null && !url.trim().isEmpty()) || System.getenv("DB_HOST") != null;
    }

    private static void seedDefaultAccounts() {
        Connection conn = connect();

        if (conn == null && isDatabaseConfigured()) {
            // A database is configured but unreachable (outage or bad DATABASE_URL). This is a
            // real deployment, so the publicly known demo logins must not become valid on it.
            System.err.println("[Database] Configured database is unreachable - demo accounts NOT created. Check DATABASE_URL.");
            return;
        }

        if (conn == null) {
            // No real database reachable: this process IS the database for
            // this run, so seed the demo accounts into the in-memory store.
            // These credentials must never also exist while conn != null —
            // see the comment below.
            OrgRecord demoOrg = new OrgRecord(1, "Demo Organization", "ORG1000");
            orgsByCode.putIfAbsent("ORG1000", demoOrg);
            orgsById.putIfAbsent(1, demoOrg);

            UserRecord demoAdmin = new UserRecord(1, "Manager User", "admin@mld.com",
                    PasswordUtil.hashPassword("admin123"), "ADMIN", 1);
            UserRecord demoEmp = new UserRecord(2, "Employee User", "employee@mld.com",
                    PasswordUtil.hashPassword("emp123"), "EMPLOYEE", 1);
            usersByEmail.putIfAbsent(demoAdmin.email, demoAdmin);
            usersByEmail.putIfAbsent(demoEmp.email, demoEmp);
            usersById.putIfAbsent(demoAdmin.userId, demoAdmin);
            usersById.putIfAbsent(demoEmp.userId, demoEmp);
            // New in-memory orgs/users must not reuse the demo IDs.
            nextOrgId = Math.max(nextOrgId, 2);
            nextUserId = Math.max(nextUserId, 3);
            System.out.println("[Database] No DATABASE_URL reachable - seeded demo accounts into the in-memory store.");
            return;
        }

        // A real database is configured and reachable. Deliberately do NOT
        // seed usersByEmail/orgsByCode in this branch: login() falls back to
        // usersByEmail if the Postgres call throws, and loginWithGoogle()
        // falls back to it on any DB miss. A hardcoded admin@mld.com/admin123
        // sitting in memory would turn either fallback into an
        // authentication bypass on a real deployment, even with
        // SEED_DEMO_ACCOUNTS unset. Postgres seeding itself stays opt-in,
        // unchanged from before.
        try {
            if ("true".equalsIgnoreCase(System.getenv("SEED_DEMO_ACCOUNTS"))) {
                String checkOrg = "SELECT COUNT(*) FROM organizations";
                try (Statement st = conn.createStatement(); ResultSet rs = st.executeQuery(checkOrg)) {
                    if (rs.next() && rs.getInt(1) == 0) {
                        String insOrg = "INSERT INTO organizations (org_id, org_name, org_code) VALUES (1, 'Demo Organization', 'ORG1000')";
                        st.executeUpdate(insOrg);

                        String insAdmin = "INSERT INTO users (name, email, password, role, org_id) VALUES ('Manager User', 'admin@mld.com', '"
                                + PasswordUtil.hashPassword("admin123") + "', 'ADMIN', 1)";
                        String insEmp = "INSERT INTO users (name, email, password, role, org_id) VALUES ('Employee User', 'employee@mld.com', '"
                                + PasswordUtil.hashPassword("emp123") + "', 'EMPLOYEE', 1)";
                        st.executeUpdate(insAdmin);
                        st.executeUpdate(insEmp);
                        System.out.println("[Database] Default seed accounts initialized in PostgreSQL.");
                    }
                }
            } else {
                System.out.println("[Database] Skipping PostgreSQL demo account seeding (SEED_DEMO_ACCOUNTS not set).");
            }
        } catch (Exception e) {
            System.err.println("[Database Seed Note] " + e.getMessage());
        } finally {
            try {
                conn.close();
            } catch (Exception ignored) {
            }
        }
    }

    // --- High Level DAO Methods supporting both PostgreSQL & In-Memory Fallback
    // ---

    public static String escapeJson(String input) {
        if (input == null)
            return "";
        return input.replace("\\", "\\\\")
                .replace("\"", "\\\"")
                .replace("\b", "\\b")
                .replace("\f", "\\f")
                .replace("\n", "\\n")
                .replace("\r", "\\r")
                .replace("\t", "\\t");
    }

    public static class LoginResult {
        public boolean success;
        public String token;
        public String role;
        public String name;
        public String message;

        public LoginResult(boolean success, String token, String role, String name, String message) {
            this.success = success;
            this.token = token;
            this.role = role;
            this.name = name;
            this.message = message;
        }
    }

    public static LoginResult login(String email, String password) {
        Connection conn = connect();
        if (conn != null) {
            try {
                String sql = "SELECT * FROM users WHERE LOWER(TRIM(email)) = LOWER(TRIM(?))";
                PreparedStatement pstmt = conn.prepareStatement(sql);
                pstmt.setString(1, email != null ? email.trim() : "");
                ResultSet rs = pstmt.executeQuery();
                if (rs.next()) {
                    String storedHash = rs.getString("password");
                    if (!PasswordUtil.verifyPassword(password != null ? password.trim() : "", storedHash)) {
                        conn.close();
                        return new LoginResult(false, null, null, null, "Invalid email or password.");
                    }
                    String role = rs.getString("role");
                    int userId = rs.getInt("user_id");
                    String name = rs.getString("name");
                    int orgId = rs.getInt("org_id");
                    boolean wasOrgNull = rs.wasNull();

                    boolean orgExists = false;
                    if (!wasOrgNull && orgId > 0) {
                        try {
                            String chkSql = "SELECT org_id FROM organizations WHERE org_id = ?";
                            PreparedStatement chkStmt = conn.prepareStatement(chkSql);
                            chkStmt.setInt(1, orgId);
                            ResultSet chkRs = chkStmt.executeQuery();
                            if (chkRs.next()) {
                                orgExists = true;
                            }
                        } catch (Exception ignore) {}
                    }

                    if (!orgExists) {
                        conn.close();
                        if ("ADMIN".equalsIgnoreCase(role) || "MANAGER".equalsIgnoreCase(role)) {
                            return new LoginResult(false, null, null, null, "No registered workspace found for this account. Please register your workspace first.");
                        } else {
                            return new LoginResult(false, null, null, null, "You haven't joined any workspace yet. Please join with your Workspace Code first.");
                        }
                    }

                    String uuid = UUID.randomUUID().toString();
                    try {
                        String ensureCol = "ALTER TABLE devices ADD COLUMN IF NOT EXISTS user_id INTEGER";
                        try (Statement st = conn.createStatement()) {
                            st.executeUpdate(ensureCol);
                        } catch (Exception ignored) {
                        }

                        String insertDevice = "INSERT INTO devices(device_uuid, user_id) VALUES (?, ?)";
                        PreparedStatement dStmt = conn.prepareStatement(insertDevice);
                        dStmt.setString(1, uuid);
                        dStmt.setInt(2, userId);
                        dStmt.executeUpdate();
                    } catch (Exception devErr) {
                        System.err.println("[Device Log Warning] " + devErr.getMessage());
                    }
                    devicesToUserId.put(uuid, userId);
                    devicesToOrgId.put(uuid, orgId);
                    devicesToRole.put(uuid, role);

                    conn.close();
                    return new LoginResult(true, uuid, role, name, "Login successful");
                }
                conn.close();
                return new LoginResult(false, null, null, null, "Invalid email or password.");
            } catch (Exception e) {
                try {
                    conn.close();
                } catch (Exception ignored) {
                }
            }
        }

        // Fallback Store Login
        String cleanEmail = email != null ? email.trim() : "";
        String cleanPass = password != null ? password.trim() : "";

        for (UserRecord user : usersByEmail.values()) {
            if (user.email != null && user.email.trim().equalsIgnoreCase(cleanEmail) &&
                    PasswordUtil.verifyPassword(cleanPass, user.password)) {
                OrgRecord org = orgsById.get(user.orgId);
                if (org == null) {
                    if ("ADMIN".equalsIgnoreCase(user.role) || "MANAGER".equalsIgnoreCase(user.role)) {
                        return new LoginResult(false, null, null, null, "No registered workspace found for this account. Please register your workspace first.");
                    } else {
                        return new LoginResult(false, null, null, null, "You haven't joined any workspace yet. Please join with your Workspace Code first.");
                    }
                }
                String uuid = UUID.randomUUID().toString();
                devicesToUserId.put(uuid, user.userId);
                devicesToOrgId.put(uuid, user.orgId);
                devicesToRole.put(uuid, user.role);
                return new LoginResult(true, uuid, user.role, user.name, "Login successful");
            }
        }
        return new LoginResult(false, null, null, null, "Invalid email or password.");
    }

    public static class OrgSignupResult {
        public boolean success;
        public String orgCode;
        public String message;

        public OrgSignupResult(boolean success, String orgCode, String message) {
            this.success = success;
            this.orgCode = orgCode;
            this.message = message;
        }
    }

    /** Emails are stored and compared lower-cased and trimmed, so case variants cannot create duplicate accounts. */
    public static String normalizeEmail(String email) {
        return email == null ? "" : email.trim().toLowerCase();
    }

    private static boolean emailExists(Connection conn, String normalizedEmail) throws SQLException {
        try (PreparedStatement ps = conn.prepareStatement("SELECT 1 FROM users WHERE LOWER(TRIM(email)) = ?")) {
            ps.setString(1, normalizedEmail);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next();
            }
        }
    }

    private static boolean emailExistsInMemory(String normalizedEmail) {
        for (UserRecord u : usersByEmail.values()) {
            if (u.email != null && normalizeEmail(u.email).equals(normalizedEmail))
                return true;
        }
        return false;
    }

    /** Picks an org code not already used in the database (or in memory when there is no database). */
    private static String generateUniqueOrgCode(Connection conn) throws SQLException {
        for (int attempt = 0; attempt < 50; attempt++) {
            String code = "ORG" + (1000 + SECURE_RANDOM.nextInt(9000));
            if (conn == null) {
                if (!orgsByCode.containsKey(code))
                    return code;
                continue;
            }
            try (PreparedStatement ps = conn.prepareStatement("SELECT 1 FROM organizations WHERE UPPER(org_code) = ?")) {
                ps.setString(1, code);
                try (ResultSet rs = ps.executeQuery()) {
                    if (!rs.next())
                        return code;
                }
            }
        }
        throw new SQLException("Could not allocate a unique organization code.");
    }

    private static void rollbackQuietly(Connection conn) {
        try {
            conn.rollback();
        } catch (Exception ignored) {
        }
    }

    public static OrgSignupResult signupOrg(String orgName, String managerName, String email, String password) {
        if (orgName == null || orgName.trim().isEmpty() || managerName == null || managerName.trim().isEmpty()
                || email == null || email.trim().isEmpty() || password == null || password.trim().isEmpty()) {
            return new OrgSignupResult(false, null, "All fields are required.");
        }
        email = normalizeEmail(email);
        if (password.length() < 6) {
            return new OrgSignupResult(false, null, "Password must be at least 6 characters.");
        }
        if (!email.contains("@")) {
            return new OrgSignupResult(false, null, "Invalid email address format.");
        }

        Connection conn = connect();
        if (conn != null) {
            // A real database is in use: never fall back to memory here, or the account
            // would appear to succeed and then vanish on restart.
            try {
                conn.setAutoCommit(false);
                if (emailExists(conn, email)) {
                    return new OrgSignupResult(false, null,
                            "Email address is already registered. Please login or use a different email.");
                }
                String orgCode = generateUniqueOrgCode(conn);
                int orgId;
                try (PreparedStatement pstmt = conn.prepareStatement(
                        "INSERT INTO organizations(org_name, org_code) VALUES (?, ?)",
                        java.sql.Statement.RETURN_GENERATED_KEYS)) {
                    pstmt.setString(1, orgName);
                    pstmt.setString(2, orgCode);
                    pstmt.executeUpdate();
                    try (ResultSet generatedKeys = pstmt.getGeneratedKeys()) {
                        if (!generatedKeys.next())
                            throw new SQLException("Organization insert returned no id.");
                        orgId = generatedKeys.getInt(1);
                    }
                }
                try (PreparedStatement pstmtUser = conn.prepareStatement(
                        "INSERT INTO users(name, email, password, role, org_id) VALUES (?, ?, ?, ?, ?)")) {
                    pstmtUser.setString(1, managerName);
                    pstmtUser.setString(2, email);
                    pstmtUser.setString(3, PasswordUtil.hashPassword(password));
                    pstmtUser.setString(4, "ADMIN");
                    pstmtUser.setInt(5, orgId);
                    pstmtUser.executeUpdate();
                }
                conn.commit();
                return new OrgSignupResult(true, orgCode, "Organization registered successfully.");
            } catch (Exception e) {
                rollbackQuietly(conn);
                System.err.println("[Signup Org Error] " + e.getMessage());
                return new OrgSignupResult(false, null, "Registration failed due to a server error. Please try again.");
            } finally {
                try {
                    conn.close();
                } catch (Exception ignored) {
                }
            }
        }

        // In-memory mode (no database configured or reachable)
        if (emailExistsInMemory(email)) {
            return new OrgSignupResult(false, null,
                    "Email address is already registered. Please login or use a different email.");
        }
        String orgCode;
        try {
            orgCode = generateUniqueOrgCode(null);
        } catch (SQLException e) {
            return new OrgSignupResult(false, null, "Registration failed. Please try again.");
        }

        OrgRecord newOrg = new OrgRecord(nextOrgId++, orgName, orgCode);
        orgsByCode.put(orgCode, newOrg);
        orgsById.put(newOrg.orgId, newOrg);

        UserRecord newAdmin = new UserRecord(nextUserId++, managerName, email, PasswordUtil.hashPassword(password),
                "ADMIN", newOrg.orgId);
        usersByEmail.put(email, newAdmin);
        usersById.put(newAdmin.userId, newAdmin);

        return new OrgSignupResult(true, orgCode, "Organization registered successfully. Manager account created.");
    }

    public static class EmpSignupResult {
        public boolean success;
        public String message;

        public EmpSignupResult(boolean success, String message) {
            this.success = success;
            this.message = message;
        }
    }

    public static EmpSignupResult signupEmp(String name, String email, String password, String orgCode) {
        if (name == null || name.trim().isEmpty() || email == null || email.trim().isEmpty() || password == null
                || password.trim().isEmpty() || orgCode == null || orgCode.trim().isEmpty()) {
            return new EmpSignupResult(false, "All fields are required.");
        }
        if (password.length() < 6) {
            return new EmpSignupResult(false, "Password must be at least 6 characters.");
        }
        if (!email.contains("@")) {
            return new EmpSignupResult(false, "Invalid email address format.");
        }
        email = normalizeEmail(email);
        orgCode = orgCode.trim().toUpperCase();

        Connection conn = connect();
        if (conn != null) {
            // Real database in use: report errors instead of silently creating an in-memory account.
            try {
                int orgId;
                try (PreparedStatement pstmtOrg = conn.prepareStatement(
                        "SELECT org_id FROM organizations WHERE UPPER(TRIM(org_code)) = ?")) {
                    pstmtOrg.setString(1, orgCode);
                    try (ResultSet rsOrg = pstmtOrg.executeQuery()) {
                        if (!rsOrg.next())
                            return new EmpSignupResult(false, "Invalid Organization Code.");
                        orgId = rsOrg.getInt("org_id");
                    }
                }
                if (emailExists(conn, email)) {
                    return new EmpSignupResult(false, "Account already exists with this email! Please log in.");
                }
                try (PreparedStatement pstmtUser = conn.prepareStatement(
                        "INSERT INTO users(name, email, password, role, org_id) VALUES (?, ?, ?, ?, ?)")) {
                    pstmtUser.setString(1, name);
                    pstmtUser.setString(2, email);
                    pstmtUser.setString(3, PasswordUtil.hashPassword(password));
                    pstmtUser.setString(4, "EMPLOYEE");
                    pstmtUser.setInt(5, orgId);
                    pstmtUser.executeUpdate();
                }
                return new EmpSignupResult(true, "Employee registered successfully.");
            } catch (Exception e) {
                System.err.println("[Signup Emp Error] " + e.getMessage());
                return new EmpSignupResult(false, "Registration failed due to a server error. Please try again.");
            } finally {
                try {
                    conn.close();
                } catch (Exception ignored) {
                }
            }
        }

        // In-memory mode (no database configured or reachable)
        OrgRecord org = orgsByCode.get(orgCode);
        if (org == null) {
            return new EmpSignupResult(false, "Invalid Organization Code.");
        }

        if (emailExistsInMemory(email)) {
            return new EmpSignupResult(false, "Account already exists with this email! Please log in.");
        }

        UserRecord newEmp = new UserRecord(nextUserId++, name, email, PasswordUtil.hashPassword(password), "EMPLOYEE",
                org.orgId);
        usersByEmail.put(email, newEmp);
        usersById.put(newEmp.userId, newEmp);
        return new EmpSignupResult(true, "Employee registered successfully.");
    }

    public static class JoinValidationResult {
        public boolean allowed;
        public String message;

        public JoinValidationResult(boolean allowed, String message) {
            this.allowed = allowed;
            this.message = message;
        }
    }

    private static final Map<String, Integer> activeSessionsOrgMap = new ConcurrentHashMap<>();

    public static String createSession(String token) {
        // Codes are never reused (sessions.session_code is UNIQUE and old sessions are kept),
        // so use a large space and a bounded number of attempts instead of looping forever.
        String sessionCode = null;
        for (int attempt = 0; attempt < 50; attempt++) {
            String candidate = "MLD" + (100000 + SECURE_RANDOM.nextInt(900000));
            if (!sessionCodeExists(candidate)) {
                sessionCode = candidate;
                break;
            }
        }
        if (sessionCode == null) {
            throw new IllegalStateException("Could not allocate a unique meeting code.");
        }
        activeSessions.put(sessionCode.toUpperCase(), sessionCode);

        Connection conn = connect();
        if (conn != null) {
            try {
                int userId = -1;
                int orgId = -1;
                String getUserSql = "SELECT u.user_id, u.org_id FROM devices d JOIN users u ON d.user_id = u.user_id WHERE d.device_uuid = ?";
                try (PreparedStatement ps = conn.prepareStatement(getUserSql)) {
                    ps.setString(1, token);
                    ResultSet rs = ps.executeQuery();
                    if (rs.next()) {
                        userId = rs.getInt("user_id");
                        orgId = rs.getInt("org_id");
                    }
                }
                if (orgId != -1) {
                    activeSessionsOrgMap.put(sessionCode.toUpperCase(), orgId);
                }
                // Expires in 12 hours
                String sql = "INSERT INTO sessions(session_code, created_by, org_id, status, expires_at) VALUES (?, ?, ?, 'ACTIVE', CURRENT_TIMESTAMP + INTERVAL '12 hours')";
                try (PreparedStatement pstmt = conn.prepareStatement(sql)) {
                    pstmt.setString(1, sessionCode);
                    if (userId != -1)
                        pstmt.setInt(2, userId);
                    else
                        pstmt.setNull(2, java.sql.Types.INTEGER);
                    if (orgId != -1)
                        pstmt.setInt(3, orgId);
                    else
                        pstmt.setNull(3, java.sql.Types.INTEGER);
                    pstmt.executeUpdate();
                }
            } catch (Exception ignored) {
            } finally {
                try {
                    conn.close();
                } catch (Exception ignore) {
                }
            }
        }
        return sessionCode;
    }

    public static boolean sessionCodeExists(String code) {
        Connection conn = connect();
        if (conn != null) {
            try {
                String sql = "SELECT 1 FROM sessions WHERE UPPER(session_code) = ?";
                try (PreparedStatement ps = conn.prepareStatement(sql)) {
                    ps.setString(1, code.toUpperCase());
                    ResultSet rs = ps.executeQuery();
                    return rs.next();
                }
            } catch (Exception ignored) {
            } finally {
                try {
                    conn.close();
                } catch (Exception ignore) {
                }
            }
        }
        return activeSessions.containsKey(code.toUpperCase());
    }

    public static void invalidateSession(String sessionCode) {
        if (sessionCode == null)
            return;
        activeSessions.remove(sessionCode.toUpperCase());
        activeSessionsOrgMap.remove(sessionCode.toUpperCase());
        Connection conn = connect();
        if (conn != null) {
            try {
                String sql = "UPDATE sessions SET status = 'STOPPED' WHERE UPPER(session_code) = ?";
                try (PreparedStatement ps = conn.prepareStatement(sql)) {
                    ps.setString(1, sessionCode.toUpperCase());
                    ps.executeUpdate();
                }
            } catch (Exception ignored) {
            } finally {
                try {
                    conn.close();
                } catch (Exception ignore) {
                }
            }
        }
    }

    public static JoinValidationResult validateSessionOrgAccess(String sessionCode, String employeeUuid) {
        if (sessionCode == null || sessionCode.isEmpty()) {
            return new JoinValidationResult(false, "Invalid session code.");
        }
        String upperCode = sessionCode.trim().toUpperCase();

        Connection conn = connect();
        if (conn != null) {
            try {
                // 1. Get session's org_id
                Integer sessionOrgId = null;
                String sessSql = "SELECT org_id FROM sessions WHERE UPPER(session_code) = ? AND status = 'ACTIVE' AND expires_at > CURRENT_TIMESTAMP";
                try (PreparedStatement ps = conn.prepareStatement(sessSql)) {
                    ps.setString(1, upperCode);
                    ResultSet rs = ps.executeQuery();
                    if (rs.next()) {
                        Object obj = rs.getObject("org_id");
                        if (obj != null)
                            sessionOrgId = ((Number) obj).intValue();
                    } else {
                        conn.close();
                        return new JoinValidationResult(false, "Invalid or expired session code.");
                    }
                }

                // 2. Get employee's org_id
                Integer empOrgId = null;
                String empSql = "SELECT u.org_id FROM devices d JOIN users u ON d.user_id = u.user_id WHERE d.device_uuid = ?";
                try (PreparedStatement ps = conn.prepareStatement(empSql)) {
                    ps.setString(1, employeeUuid);
                    ResultSet rs = ps.executeQuery();
                    if (rs.next()) {
                        Object obj = rs.getObject("org_id");
                        if (obj != null)
                            empOrgId = ((Number) obj).intValue();
                    }
                }

                conn.close();

                // 3. Enforce Organization Security Boundary
                if (sessionOrgId != null && empOrgId != null && !sessionOrgId.equals(empOrgId)) {
                    return new JoinValidationResult(false,
                            "Access denied: This session code was generated by another organization.");
                }

                return new JoinValidationResult(true, "Session validated successfully.");

            } catch (Exception e) {
                try {
                    conn.close();
                } catch (Exception ignored) {
                }
            }
        }

        // Fallback Store Check
        if (activeSessions.containsKey(upperCode)) {
            Integer sessionOrgId = activeSessionsOrgMap.get(upperCode);
            Integer empUserId = devicesToUserId.get(employeeUuid);
            if (sessionOrgId != null && empUserId != null) {
                for (UserRecord u : usersByEmail.values()) {
                    if (u.userId == empUserId) {
                        if (u.orgId != sessionOrgId) {
                            return new JoinValidationResult(false,
                                    "Access denied: This session code was generated by another organization.");
                        }
                    }
                }
            }
            return new JoinValidationResult(true, "Session validated successfully.");
        }

        return new JoinValidationResult(false, "Invalid session code.");
    }

    public static boolean isValidDeviceUuid(String uuid) {
        if (uuid == null || uuid.isEmpty())
            return false;
        if (devicesToUserId.containsKey(uuid))
            return true;
        Connection conn = connect();
        if (conn != null) {
            try {
                String sql = "SELECT user_id FROM devices WHERE device_uuid = ?";
                try (PreparedStatement pstmt = conn.prepareStatement(sql)) {
                    pstmt.setString(1, uuid);
                    ResultSet rs = pstmt.executeQuery();
                    if (rs.next()) {
                        conn.close();
                        return true;
                    }
                }
            } catch (Exception ignored) {
            } finally {
                try {
                    conn.close();
                } catch (Exception ignored) {
                }
            }
        }
        return false;
    }

    public static boolean isValidSession(String sessionCode) {
        if (sessionCode == null || sessionCode.isEmpty())
            return false;
        String upperCode = sessionCode.trim().toUpperCase();

        if (activeSessions.containsKey(upperCode))
            return true;

        Connection conn = connect();
        if (conn != null) {
            try {
                String sql = "SELECT * FROM sessions WHERE UPPER(session_code) = ?";
                try (PreparedStatement pstmt = conn.prepareStatement(sql)) {
                    pstmt.setString(1, upperCode);
                    ResultSet rs = pstmt.executeQuery();
                    if (rs.next()) {
                        conn.close();
                        return true;
                    }
                }
            } catch (Exception ignored) {
            } finally {
                try {
                    conn.close();
                } catch (Exception ignored) {
                }
            }
        }
        return false;
    }

    public static String getEmployeeNameByUuid(String uuid) {
        if (uuid == null || uuid.isEmpty())
            return "Employee";

        Connection conn = connect();
        if (conn != null) {
            try {
                String sql = "SELECT u.name, u.role FROM devices d JOIN users u ON d.user_id = u.user_id WHERE LOWER(d.device_uuid) = LOWER(?)";
                try (PreparedStatement pstmt = conn.prepareStatement(sql)) {
                    pstmt.setString(1, uuid);
                    ResultSet rs = pstmt.executeQuery();
                    if (rs.next()) {
                        String role = rs.getString("role");
                        if ("ADMIN".equalsIgnoreCase(role) || "MANAGER".equalsIgnoreCase(role)) {
                            String name = rs.getString("name");
                            conn.close();
                            return name + " (" + role + ")";
                        }
                        String name = rs.getString("name");
                        conn.close();
                        return name;
                    }
                }
            } catch (Exception ignored) {
            } finally {
                try {
                    conn.close();
                } catch (Exception ignored) {
                }
            }
        }

        // Fallback name resolution
        Integer userId = devicesToUserId.get(uuid);
        if (userId == null) userId = devicesToUserId.get(uuid.toLowerCase());
        if (userId == null) userId = devicesToUserId.get(uuid.toUpperCase());
        if (userId != null) {
            for (UserRecord u : usersByEmail.values()) {
                if (u.userId == userId) {
                    if ("ADMIN".equalsIgnoreCase(u.role) || "MANAGER".equalsIgnoreCase(u.role))
                        return null;
                    return u.name;
                }
            }
        }
        return "Employee (" + (uuid.length() > 6 ? uuid.substring(0, 6) : uuid) + ")";
    }

    public static void saveEngagementLog(String sessionCode, String uuid, double score, String status, int totalChecks,
            int focusedChecks, boolean webcamActive, String timelineJson) {
        Connection conn = connect();
        if (conn != null) {
            try {
                String sql = "INSERT INTO engagement_logs(session_code, device_uuid, score, status, total_checks, focused_checks, webcam_active, timeline, is_live) VALUES (?, ?, ?, ?, ?, ?, ?, ?, true)";
                try (PreparedStatement pstmt = conn.prepareStatement(sql)) {
                    pstmt.setString(1, sessionCode);
                    pstmt.setString(2, uuid);
                    pstmt.setDouble(3, score);
                    pstmt.setString(4, status);
                    pstmt.setInt(5, totalChecks);
                    pstmt.setInt(6, focusedChecks);
                    pstmt.setBoolean(7, webcamActive);
                    pstmt.setString(8, timelineJson != null ? timelineJson : "");
                    pstmt.executeUpdate();
                }
            } catch (Exception ignored) {
            } finally {
                try {
                    conn.close();
                } catch (Exception ignored) {
                }
            }
        }
    }

    public static class NotifRecord {
        public int userId;
        public String message;
        public long timestamp;

        public NotifRecord(int userId, String message, long timestamp) {
            this.userId = userId;
            this.message = message;
            this.timestamp = timestamp;
        }
    }

    private static List<NotifRecord> notifs = new java.util.concurrent.CopyOnWriteArrayList<>();

    public static String getRecentNotifications(String token) {
        int userId = getUserIdFromToken(token);
        if (userId == -1)
            return "[]";

        Connection conn = connect();
        if (conn != null) {
            try {
                String sql = "SELECT message, created_at FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 10";
                PreparedStatement ps = conn.prepareStatement(sql);
                ps.setInt(1, userId);
                ResultSet rs = ps.executeQuery();
                StringBuilder json = new StringBuilder("[");
                while (rs.next()) {
                    if (json.length() > 1)
                        json.append(",");
                    json.append("{\"message\":\"").append(escapeJson(rs.getString("message"))).append("\"}");
                }
                json.append("]");
                conn.close();
                return json.toString();
            } catch (Exception e) {
                try {
                    conn.close();
                } catch (Exception ignore) {
                }
            }
        }

        // Fallback
        StringBuilder json = new StringBuilder("[");
        for (NotifRecord n : notifs) {
            if (n.userId == userId) {
                if (json.length() > 1)
                    json.append(",");
                json.append("{\"message\":\"").append(escapeJson(n.message)).append("\"}");
            }
        }
        json.append("]");
        return json.toString();
    }

    public static String getEmployeesByManagerToken(String token) {
        int orgId = getOrgIdFromToken(token);
        if (orgId == -1)
            return "[]";

        Connection conn = connect();
        if (conn != null) {
            try {
                String sql = "SELECT user_id, name, email FROM users WHERE org_id = ? AND role = 'EMPLOYEE'";
                PreparedStatement ps = conn.prepareStatement(sql);
                ps.setInt(1, orgId);
                ResultSet rs = ps.executeQuery();
                StringBuilder json = new StringBuilder("[");
                while (rs.next()) {
                    if (json.length() > 1)
                        json.append(",");
                    json.append("{\"id\":").append(rs.getInt("user_id"))
                            .append(",\"name\":\"").append(escapeJson(rs.getString("name")))
                            .append("\",\"email\":\"").append(escapeJson(rs.getString("email"))).append("\"}");
                }
                json.append("]");
                conn.close();
                return json.toString();
            } catch (Exception e) {
                try {
                    conn.close();
                } catch (Exception ignore) {
                }
            }
        }

        // Fallback
        StringBuilder json = new StringBuilder("[");
        for (UserRecord u : usersById.values()) {
            if (u.orgId == orgId && "EMPLOYEE".equals(u.role)) {
                if (json.length() > 1)
                    json.append(",");
                json.append("{\"id\":").append(u.userId)
                        .append(",\"name\":\"").append(escapeJson(u.name))
                        .append("\",\"email\":\"").append(escapeJson(u.email)).append("\"}");
            }
        }
        json.append("]");
        return json.toString();
    }

    public static boolean removeEmployee(String token, int empId) {
        String callerRole = getUserRoleFromToken(token);
        if (!"ADMIN".equalsIgnoreCase(callerRole) && !"MANAGER".equalsIgnoreCase(callerRole)) {
            return false;
        }
        int orgId = getOrgIdFromToken(token);
        if (orgId == -1)
            return false;

        Connection conn = connect();
        if (conn != null) {
            try {
                conn.setAutoCommit(false);

                // Authorize FIRST: the target must be an employee of the caller's organization.
                // Nothing may be deleted for users outside the caller's org.
                try (PreparedStatement chk = conn.prepareStatement(
                        "SELECT 1 FROM users WHERE user_id = ? AND org_id = ? AND role = 'EMPLOYEE'")) {
                    chk.setInt(1, empId);
                    chk.setInt(2, orgId);
                    try (ResultSet rs = chk.executeQuery()) {
                        if (!rs.next()) {
                            rollbackQuietly(conn);
                            return false;
                        }
                    }
                }

                String[] deletes = {
                        "DELETE FROM notifications WHERE user_id = ?",
                        "DELETE FROM session_invites WHERE user_id = ?",
                        "DELETE FROM engagement_logs WHERE LOWER(device_uuid) IN (SELECT LOWER(device_uuid) FROM devices WHERE user_id = ?)",
                        "DELETE FROM devices WHERE user_id = ?"
                };
                for (String sql : deletes) {
                    try (PreparedStatement ps = conn.prepareStatement(sql)) {
                        ps.setInt(1, empId);
                        ps.executeUpdate();
                    }
                }

                int rows;
                try (PreparedStatement ps = conn.prepareStatement(
                        "DELETE FROM users WHERE user_id = ? AND org_id = ? AND role = 'EMPLOYEE'")) {
                    ps.setInt(1, empId);
                    ps.setInt(2, orgId);
                    rows = ps.executeUpdate();
                }

                conn.commit();
                forgetUser(empId);
                return rows > 0;
            } catch (Exception e) {
                rollbackQuietly(conn);
                System.err.println("[Remove Employee Error] " + e.getMessage());
                return false;
            } finally {
                try {
                    conn.close();
                } catch (Exception ignore) {
                }
            }
        }

        // In-memory mode
        UserRecord emp = usersById.get(empId);
        if (emp != null && emp.orgId == orgId && "EMPLOYEE".equals(emp.role)) {
            forgetUser(empId);
            return true;
        }
        return false;
    }

    /**
     * Drops a deleted user from every in-memory store, including all three token caches,
     * so tokens issued to that user stop authenticating immediately (not only after a restart).
     */
    private static void forgetUser(int userId) {
        UserRecord emp = usersById.remove(userId);
        if (emp != null && emp.email != null)
            usersByEmail.remove(emp.email);
        usersByEmail.values().removeIf(u -> u.userId == userId);
        java.util.Set<String> tokens = new java.util.HashSet<>();
        for (Map.Entry<String, Integer> e : devicesToUserId.entrySet()) {
            if (e.getValue() == userId)
                tokens.add(e.getKey());
        }
        for (String t : tokens) {
            devicesToUserId.remove(t);
            devicesToOrgId.remove(t);
            devicesToRole.remove(t);
        }
        pendingInvites.remove(userId);
    }

    public static String getManagerProfile(String token) {
        int userId = getUserIdFromToken(token);
        if (userId == -1)
            return "{}";

        Connection conn = connect();
        if (conn != null) {
            try {
                String sql = "SELECT u.name, u.email, o.org_name, o.org_code FROM users u JOIN organizations o ON u.org_id = o.org_id WHERE u.user_id = ?";
                PreparedStatement ps = conn.prepareStatement(sql);
                ps.setInt(1, userId);
                ResultSet rs = ps.executeQuery();
                if (rs.next()) {
                    String json = "{\"name\":\"" + escapeJson(rs.getString("name")) + "\",\"email\":\""
                            + escapeJson(rs.getString("email"))
                            + "\",\"orgName\":\"" + escapeJson(rs.getString("org_name")) + "\",\"orgCode\":\""
                            + escapeJson(rs.getString("org_code")) + "\"}";
                    conn.close();
                    return json;
                }
                conn.close();
            } catch (Exception e) {
                try {
                    conn.close();
                } catch (Exception ignore) {
                }
            }
        }

        // Fallback
        UserRecord manager = usersById.get(userId);
        if (manager != null) {
            OrgRecord org = orgsById.get(manager.orgId);
            if (org != null) {
                return "{\"name\":\"" + escapeJson(manager.name) + "\",\"email\":\"" + escapeJson(manager.email)
                        + "\",\"orgName\":\"" + escapeJson(org.orgName) + "\",\"orgCode\":\"" + escapeJson(org.orgCode)
                        + "\"}";
            }
        }
        return "{}";
    }

    public static class PasswordResetOtp {
        public final String email;
        public final String otp;
        public final long expiresAt;
        public int attempts;

        public PasswordResetOtp(String email, String otp, long expiresAt) {
            this.email = email;
            this.otp = otp;
            this.expiresAt = expiresAt;
            this.attempts = 0;
        }
    }

    private static final Map<String, PasswordResetOtp> resetOtpsByEmail = new ConcurrentHashMap<>();
    private static final long RESET_CODE_TTL_MS = 10 * 60 * 1000L;
    private static final long RESET_CODE_COOLDOWN_MS = 60 * 1000L;
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();

    public static class ForgotPasswordResult {
        public final boolean success;
        public final String message;
        public final String devOtp;

        public ForgotPasswordResult(boolean success, String message, String devOtp) {
            this.success = success;
            this.message = message;
            this.devOtp = devOtp;
        }
    }

    public static class ResetPasswordResult {
        public final boolean success;
        public final String message;

        public ResetPasswordResult(boolean success, String message) {
            this.success = success;
            this.message = message;
        }
    }

    public static ForgotPasswordResult generatePasswordResetOtp(String email) {
        if (email == null || email.trim().isEmpty() || !api.InputValidator.isValidEmail(email.trim())) {
            return new ForgotPasswordResult(false, "Please provide a valid registered email address.", null);
        }
        String safeEmail = email.trim().toLowerCase();
        boolean userFound = false;

        Connection conn = connect();
        if (conn != null) {
            try {
                String sql = "SELECT user_id FROM users WHERE LOWER(TRIM(email)) = ?";
                PreparedStatement ps = conn.prepareStatement(sql);
                ps.setString(1, safeEmail);
                ResultSet rs = ps.executeQuery();
                if (rs.next()) {
                    userFound = true;
                }
                conn.close();
            } catch (Exception e) {
                try { conn.close(); } catch (Exception ignore) {}
            }
        }

        if (!userFound) {
            for (UserRecord u : usersByEmail.values()) {
                if (u.email != null && u.email.trim().equalsIgnoreCase(safeEmail)) {
                    userFound = true;
                    break;
                }
            }
        }

        if (!userFound) {
            return new ForgotPasswordResult(false, "No registered account found with this email address.", null);
        }

        // One code per minute per address: stops inbox flooding and burning the daily email quota.
        // compute() is atomic, so simultaneous requests cannot both get through.
        String otp = String.valueOf(100000 + SECURE_RANDOM.nextInt(900000));
        long now = System.currentTimeMillis();
        PasswordResetOtp fresh = new PasswordResetOtp(safeEmail, otp, now + RESET_CODE_TTL_MS);
        PasswordResetOtp stored = resetOtpsByEmail.compute(safeEmail, (k, old) ->
                old != null && now - (old.expiresAt - RESET_CODE_TTL_MS) < RESET_CODE_COOLDOWN_MS ? old : fresh);
        if (stored != fresh) {
            return new ForgotPasswordResult(false,
                    "A code was requested less than a minute ago. Please wait a minute and try again.", null);
        }

        // SECURITY: the code must never go back to whoever made the request, or anyone who
        // knows an email address could reset that account.
        // MLD_DEV_SHOW_OTP=true restores the on-screen code for local testing only.
        String devOtp = "true".equalsIgnoreCase(System.getenv("MLD_DEV_SHOW_OTP")) ? otp : null;

        if (service.EmailSender.isConfigured()) {
            if (service.EmailSender.sendPasswordResetCode(safeEmail, otp)) {
                return new ForgotPasswordResult(true,
                        "We emailed you a 6-digit code. It expires in 10 minutes. Check your spam folder if you don't see it.",
                        devOtp);
            }
            resetOtpsByEmail.remove(safeEmail, fresh); // let the user retry straight away
            return new ForgotPasswordResult(false, "We could not send the email. Please try again in a few minutes.", null);
        }

        // Email is not set up: an operator can relay the code from the server log.
        System.out.println("[MLD-AUTH] RESEND_API_KEY not set. Password reset code for " + safeEmail + ": " + otp);
        return new ForgotPasswordResult(true,
                "A 6-digit code has been issued. It expires in 10 minutes. Contact your administrator to get it.", devOtp);
    }

    public static ResetPasswordResult resetPasswordWithOtp(String email, String otp, String newPassword) {
        if (email == null || email.trim().isEmpty()) {
            return new ResetPasswordResult(false, "Email address is required.");
        }
        if (otp == null || otp.trim().isEmpty()) {
            return new ResetPasswordResult(false, "Verification code is required.");
        }
        if (newPassword == null || !api.InputValidator.isValidPassword(newPassword)) {
            return new ResetPasswordResult(false, "Password must be at least 8 characters long and contain uppercase, lowercase, and a number.");
        }

        String safeEmail = email.trim().toLowerCase();
        PasswordResetOtp record = resetOtpsByEmail.get(safeEmail);
        if (record == null) {
            return new ResetPasswordResult(false, "No active password reset request found for this email. Please request a new code.");
        }

        if (System.currentTimeMillis() > record.expiresAt) {
            resetOtpsByEmail.remove(safeEmail);
            return new ResetPasswordResult(false, "Verification code has expired. Please request a new code.");
        }

        record.attempts++;
        if (record.attempts > 5) {
            // Kept (not removed) so the one-minute cooldown still applies to the next request.
            return new ResetPasswordResult(false, "Too many failed attempts. Please request a new code.");
        }

        if (!record.otp.equals(otp.trim())) {
            return new ResetPasswordResult(false, "Invalid verification code. Please check and try again.");
        }

        String newHashed = PasswordUtil.hashPassword(newPassword);
        boolean updated = false;

        Connection conn = connect();
        if (conn != null) {
            try {
                String sql = "UPDATE users SET password = ? WHERE LOWER(TRIM(email)) = ?";
                PreparedStatement ps = conn.prepareStatement(sql);
                ps.setString(1, newHashed);
                ps.setString(2, safeEmail);
                int rows = ps.executeUpdate();
                conn.close();
                if (rows > 0) {
                    updated = true;
                }
            } catch (Exception e) {
                System.err.println("DB error resetting password: " + e.getMessage());
                try { conn.close(); } catch (Exception ignore) {}
            }
        }

        for (UserRecord u : usersByEmail.values()) {
            if (u.email != null && u.email.trim().equalsIgnoreCase(safeEmail)) {
                u.password = newHashed;
                UserRecord byId = usersById.get(u.userId);
                if (byId != null) {
                    byId.password = newHashed;
                }
                updated = true;
            }
        }

        if (updated) {
            resetOtpsByEmail.remove(safeEmail);
            return new ResetPasswordResult(true, "Password has been successfully reset! You can now sign in.");
        } else {
            return new ResetPasswordResult(false, "Account could not be found to update password.");
        }
    }

    public static boolean resetPassword(String token, String newPass) {
        if (!api.InputValidator.isValidPassword(newPass))
            return false;

        int userId = getUserIdFromToken(token);
        if (userId == -1)
            return false;

        Connection conn = connect();
        if (conn != null) {
            try {
                String sql = "UPDATE users SET password = ? WHERE user_id = ?";
                PreparedStatement ps = conn.prepareStatement(sql);
                ps.setString(1, PasswordUtil.hashPassword(newPass));
                ps.setInt(2, userId);
                int rows = ps.executeUpdate();
                conn.close();
                return rows > 0;
            } catch (Exception e) {
                try {
                    conn.close();
                } catch (Exception ignore) {
                }
            }
        }

        // Fallback
        UserRecord user = usersById.get(userId);
        if (user != null) {
            user.password = PasswordUtil.hashPassword(newPass);
            return true;
        }
        return false;
    }

    public static int getUserIdFromToken(String token) {
        if (token == null || token.isBlank())
            return -1;
        Integer cachedUid = devicesToUserId.get(token);
        if (cachedUid == null) cachedUid = devicesToUserId.get(token.toLowerCase());
        if (cachedUid == null) cachedUid = devicesToUserId.get(token.toUpperCase());
        if (cachedUid != null)
            return cachedUid;

        Connection conn = connect();
        if (conn != null) {
            try {
                String sql = "SELECT user_id FROM devices WHERE LOWER(device_uuid) = LOWER(?) AND user_id IS NOT NULL";
                PreparedStatement ps = conn.prepareStatement(sql);
                ps.setString(1, token);
                ResultSet rs = ps.executeQuery();
                if (rs.next()) {
                    int uid = rs.getInt("user_id");
                    devicesToUserId.put(token, uid);
                    devicesToUserId.put(token.toLowerCase(), uid);
                    conn.close();
                    return uid;
                }
                conn.close();
            } catch (Exception e) {
                try {
                    conn.close();
                } catch (Exception ignore) {
                }
            }
        }
        // Fallback
        Integer uid = devicesToUserId.get(token);
        if (uid == null) uid = devicesToUserId.get(token.toLowerCase());
        return uid != null ? uid : -1;
    }

    public static String getUserNameFromToken(String token) {
        if (token == null || token.isBlank())
            return null;
        int userId = getUserIdFromToken(token);
        if (userId == -1)
            return null;

        Connection conn = connect();
        if (conn != null) {
            try {
                String sql = "SELECT name FROM users WHERE user_id = ?";
                try (PreparedStatement ps = conn.prepareStatement(sql)) {
                    ps.setInt(1, userId);
                    ResultSet rs = ps.executeQuery();
                    if (rs.next()) {
                        String name = rs.getString("name");
                        conn.close();
                        return name;
                    }
                }
            } catch (Exception ignored) {
            } finally {
                try {
                    conn.close();
                } catch (Exception ignored) {
                }
            }
        }

        // Fallback
        UserRecord user = usersById.get(userId);
        if (user != null)
            return user.name;
        for (UserRecord u : usersByEmail.values()) {
            if (u.userId == userId)
                return u.name;
        }
        return null;
    }

    public static int getOrgIdFromToken(String token) {
        if (token == null || token.isBlank())
            return -1;
        Integer cachedOrgId = devicesToOrgId.get(token);
        if (cachedOrgId == null) cachedOrgId = devicesToOrgId.get(token.toLowerCase());
        if (cachedOrgId == null) cachedOrgId = devicesToOrgId.get(token.toUpperCase());
        if (cachedOrgId != null)
            return cachedOrgId;

        int uid = getUserIdFromToken(token);
        if (uid == -1)
            return -1;
        Connection conn = connect();
        if (conn != null) {
            try {
                String sql = "SELECT org_id FROM users WHERE user_id = ?";
                PreparedStatement ps = conn.prepareStatement(sql);
                ps.setInt(1, uid);
                ResultSet rs = ps.executeQuery();
                if (rs.next()) {
                    int orgId = rs.getInt("org_id");
                    devicesToOrgId.put(token, orgId);
                    devicesToOrgId.put(token.toLowerCase(), orgId);
                    conn.close();
                    return orgId;
                }
                conn.close();
            } catch (Exception e) {
                try {
                    conn.close();
                } catch (Exception ignore) {
                }
            }
        }
        // Fallback
        UserRecord user = usersById.get(uid);
        return user != null ? user.orgId : -1;
    }

    public static String getUserRoleFromToken(String token) {
        if (token == null || token.isBlank())
            return null;
        String cachedRole = devicesToRole.get(token);
        if (cachedRole == null) cachedRole = devicesToRole.get(token.toLowerCase());
        if (cachedRole == null) cachedRole = devicesToRole.get(token.toUpperCase());
        if (cachedRole != null)
            return cachedRole;

        int uid = getUserIdFromToken(token);
        if (uid == -1)
            return null;
        Connection conn = connect();
        if (conn != null) {
            try {
                String sql = "SELECT role FROM users WHERE user_id = ?";
                PreparedStatement ps = conn.prepareStatement(sql);
                ps.setInt(1, uid);
                ResultSet rs = ps.executeQuery();
                if (rs.next()) {
                    String role = rs.getString("role");
                    devicesToRole.put(token, role);
                    devicesToRole.put(token.toLowerCase(), role);
                    conn.close();
                    return role;
                }
                conn.close();
            } catch (Exception e) {
                try {
                    conn.close();
                } catch (Exception ignore) {
                }
            }
        }
        // Fallback
        UserRecord user = usersById.get(uid);
        return user != null ? user.role : null;
    }

    public static String loginWithGoogle(String email) {
        Connection conn = connect();
        if (conn != null) {
            try {
                String sql = "SELECT u.user_id, u.name, u.role, u.org_id, o.org_name, o.org_code " +
                             "FROM users u " +
                             "LEFT JOIN organizations o ON u.org_id = o.org_id " +
                             "WHERE LOWER(TRIM(u.email)) = LOWER(TRIM(?))";
                PreparedStatement pstmt = conn.prepareStatement(sql);
                pstmt.setString(1, email != null ? email.trim() : "");
                ResultSet rs = pstmt.executeQuery();
                if (rs.next()) {
                    int orgId = rs.getInt("org_id");
                    boolean wasOrgNull = rs.wasNull();
                    String orgName = rs.getString("org_name");
                    String orgCode = rs.getString("org_code");
                    String role = rs.getString("role");
                    int userId = rs.getInt("user_id");
                    String name = rs.getString("name");

                    if (wasOrgNull || orgId <= 0 || orgName == null) {
                        conn.close();
                        if ("ADMIN".equalsIgnoreCase(role) || "MANAGER".equalsIgnoreCase(role)) {
                            return "{\"success\": false, \"message\": \"No registered workspace found for this Google account. Please register your workspace first.\"}";
                        } else {
                            return "{\"success\": false, \"message\": \"You haven't joined any workspace yet. Please join with your Workspace Code first.\"}";
                        }
                    }

                    String uuid = UUID.randomUUID().toString();
                    try {
                        String insertDevice = "INSERT INTO devices(device_uuid, user_id) VALUES (?, ?)";
                        PreparedStatement dStmt = conn.prepareStatement(insertDevice);
                        dStmt.setString(1, uuid);
                        dStmt.setInt(2, userId);
                        dStmt.executeUpdate();
                    } catch (Exception devErr) {
                    }
                    devicesToUserId.put(uuid, userId);
                    devicesToOrgId.put(uuid, orgId);
                    devicesToRole.put(uuid, role);
                    conn.close();
                    return "{\"success\": true, \"token\": \"" + uuid + "\", \"role\": \"" + role + "\", \"name\": \""
                            + escapeJson(name) + "\", \"orgName\": \"" + escapeJson(orgName) + "\", \"orgCode\": \"" + escapeJson(orgCode) + "\"}";
                }
                conn.close();
                return "{\"success\": false, \"message\": \"You haven't joined any workspace yet. Please register your workspace or join as a participant with your Workspace Code first.\"}";
            } catch (Exception e) {
                try {
                    conn.close();
                } catch (Exception ignored) {
                }
            }
        }

        // Fallback Store Login
        UserRecord user = null;
        String cleanEmail = email != null ? email.trim().toLowerCase() : "";
        for (UserRecord u : usersByEmail.values()) {
            if (u.email != null && u.email.trim().equalsIgnoreCase(cleanEmail)) {
                user = u;
                break;
            }
        }
        if (user != null) {
            OrgRecord org = orgsById.get(user.orgId);
            if (org == null) {
                if ("ADMIN".equalsIgnoreCase(user.role) || "MANAGER".equalsIgnoreCase(user.role)) {
                    return "{\"success\": false, \"message\": \"No registered workspace found for this Google account. Please register your workspace first.\"}";
                } else {
                    return "{\"success\": false, \"message\": \"You haven't joined any workspace yet. Please join with your Workspace Code first.\"}";
                }
            }
            String uuid = UUID.randomUUID().toString();
            devicesToUserId.put(uuid, user.userId);
            devicesToOrgId.put(uuid, user.orgId);
            devicesToRole.put(uuid, user.role);
            return "{\"success\": true, \"token\": \"" + uuid + "\", \"role\": \"" + user.role + "\", \"name\": \""
                    + escapeJson(user.name) + "\", \"orgName\": \"" + escapeJson(org.orgName) + "\", \"orgCode\": \"" + escapeJson(org.orgCode) + "\"}";
        }
        return "{\"success\": false, \"message\": \"You haven't joined any workspace yet. Please register your workspace or join as a participant with your Workspace Code first.\"}";
    }

    public static String signupOrgWithGoogle(String email, String name, String orgName) {
        email = normalizeEmail(email);
        Connection conn = connect();
        if (conn != null) {
            try {
                conn.setAutoCommit(false);
                if (emailExists(conn, email)) {
                    return "{\"success\": false, \"message\": \"Email address is already registered. Please sign in or use a different email.\"}";
                }
                String orgCode = generateUniqueOrgCode(conn);
                String insertOrg = "INSERT INTO organizations(org_name, org_code) VALUES (?, ?)";
                PreparedStatement pstmt = conn.prepareStatement(insertOrg, java.sql.Statement.RETURN_GENERATED_KEYS);
                pstmt.setString(1, orgName);
                pstmt.setString(2, orgCode);
                pstmt.executeUpdate();
                ResultSet generatedKeys = pstmt.getGeneratedKeys();
                if (generatedKeys.next()) {
                    int orgId = generatedKeys.getInt(1);
                    String insertSql = "INSERT INTO users(name, email, password, role, org_id) VALUES (?, ?, ?, ?, ?)";
                    PreparedStatement pstmtUser = conn.prepareStatement(insertSql, java.sql.Statement.RETURN_GENERATED_KEYS);
                    pstmtUser.setString(1, name);
                    pstmtUser.setString(2, email);
                    pstmtUser.setString(3, PasswordUtil.hashPassword(UUID.randomUUID().toString()));
                    pstmtUser.setString(4, "ADMIN");
                    pstmtUser.setInt(5, orgId);
                    pstmtUser.executeUpdate();
                    ResultSet uKeys = pstmtUser.getGeneratedKeys();
                    int newUid = -1;
                    if (uKeys.next()) newUid = uKeys.getInt(1);

                    if (newUid == -1)
                        throw new SQLException("User insert returned no id.");

                    String uuid = UUID.randomUUID().toString();
                    try (PreparedStatement dStmt = conn.prepareStatement(
                            "INSERT INTO devices(device_uuid, user_id) VALUES (?, ?)")) {
                        dStmt.setString(1, uuid);
                        dStmt.setInt(2, newUid);
                        dStmt.executeUpdate();
                    }
                    conn.commit();
                    devicesToUserId.put(uuid, newUid);
                    devicesToOrgId.put(uuid, orgId);
                    devicesToRole.put(uuid, "ADMIN");
                    return "{\"success\": true, \"token\": \"" + uuid + "\", \"role\": \"ADMIN\", \"name\": \""
                            + escapeJson(name) + "\", \"orgCode\": \"" + orgCode + "\", \"orgName\": \"" + escapeJson(orgName) + "\"}";
                }
                rollbackQuietly(conn);
                return "{\"success\": false, \"message\": \"Failed to create workspace database entry.\"}";
            } catch (Exception e) {
                rollbackQuietly(conn);
                System.err.println("[Google Org Signup Error] " + e.getMessage());
                return "{\"success\": false, \"message\": \"Registration failed due to a server error. Please try again.\"}";
            } finally {
                try {
                    conn.close();
                } catch (Exception ignored) {
                }
            }
        }

        // In-memory mode
        if (emailExistsInMemory(email)) {
            return "{\"success\": false, \"message\": \"Email address is already registered. Please sign in or use a different email.\"}";
        }
        String orgCode;
        try {
            orgCode = generateUniqueOrgCode(null);
        } catch (SQLException e) {
            return "{\"success\": false, \"message\": \"Registration failed. Please try again.\"}";
        }
        OrgRecord newOrg = new OrgRecord(nextOrgId++, orgName, orgCode);
        orgsByCode.put(orgCode, newOrg);
        orgsById.put(newOrg.orgId, newOrg);
        UserRecord newAdmin = new UserRecord(nextUserId++, name, email,
                PasswordUtil.hashPassword(UUID.randomUUID().toString()), "ADMIN", newOrg.orgId);
        usersByEmail.put(email, newAdmin);
        usersById.put(newAdmin.userId, newAdmin);
        String uuid = UUID.randomUUID().toString();
        devicesToUserId.put(uuid, newAdmin.userId);
        devicesToOrgId.put(uuid, newAdmin.orgId);
        devicesToRole.put(uuid, "ADMIN");
        return "{\"success\": true, \"token\": \"" + uuid + "\", \"role\": \"ADMIN\", \"name\": \""
                + escapeJson(name) + "\", \"orgCode\": \"" + orgCode + "\", \"orgName\": \"" + escapeJson(orgName) + "\"}";
    }

    public static String signupEmpWithGoogle(String email, String name, String orgCode) {
        String safeCode = orgCode != null ? orgCode.trim() : "";
        String safeEmail = normalizeEmail(email);
        Connection conn = connect();
        if (conn != null) {
            try {
                String selectOrg = "SELECT org_id FROM organizations WHERE LOWER(TRIM(org_code)) = LOWER(TRIM(?))";
                PreparedStatement pstmtOrg = conn.prepareStatement(selectOrg);
                pstmtOrg.setString(1, safeCode);
                ResultSet rsOrg = pstmtOrg.executeQuery();
                if (!rsOrg.next()) {
                    conn.close();
                    return "{\"success\": false, \"message\": \"Invalid Organization Code. Please verify with your manager.\"}";
                }
                int orgId = rsOrg.getInt("org_id");

                String checkSql = "SELECT user_id, role, org_id, name FROM users WHERE LOWER(TRIM(email)) = LOWER(TRIM(?))";
                PreparedStatement checkStmt = conn.prepareStatement(checkSql);
                checkStmt.setString(1, safeEmail);
                ResultSet checkRs = checkStmt.executeQuery();
                if (checkRs.next()) {
                    int existingOrgId = checkRs.getInt("org_id");
                    int existingUserId = checkRs.getInt("user_id");
                    String existingRole = checkRs.getString("role");
                    String existingName = checkRs.getString("name");
                    if (existingOrgId == orgId) {
                        String uuid = UUID.randomUUID().toString();
                        try {
                            String insertDevice = "INSERT INTO devices(device_uuid, user_id) VALUES (?, ?)";
                            PreparedStatement dStmt = conn.prepareStatement(insertDevice);
                            dStmt.setString(1, uuid);
                            dStmt.setInt(2, existingUserId);
                            dStmt.executeUpdate();
                        } catch (Exception devErr) {}
                        conn.close();
                        return "{\"success\": true, \"token\": \"" + uuid + "\", \"role\": \"" + existingRole + "\", \"name\": \"" + escapeJson(existingName) + "\"}";
                    } else {
                        conn.close();
                        return "{\"success\": false, \"message\": \"This Google email is already registered with another organization.\"}";
                    }
                }

                String insertSql = "INSERT INTO users(name, email, password, role, org_id) VALUES (?, ?, ?, ?, ?)";
                PreparedStatement uStmt = conn.prepareStatement(insertSql, java.sql.Statement.RETURN_GENERATED_KEYS);
                uStmt.setString(1, name);
                uStmt.setString(2, safeEmail);
                uStmt.setString(3, PasswordUtil.hashPassword(UUID.randomUUID().toString()));
                uStmt.setString(4, "EMPLOYEE");
                uStmt.setInt(5, orgId);
                uStmt.executeUpdate();
                ResultSet uRs = uStmt.getGeneratedKeys();
                int newUserId = -1;
                if (uRs.next()) {
                    newUserId = uRs.getInt(1);
                    try {
                        String getManagerSql = "SELECT user_id FROM users WHERE org_id = ? AND role = 'ADMIN'";
                        PreparedStatement getManagerStmt = conn.prepareStatement(getManagerSql);
                        getManagerStmt.setInt(1, orgId);
                        ResultSet manRs = getManagerStmt.executeQuery();
                        while (manRs.next()) {
                            int managerId = manRs.getInt("user_id");
                            String insertNotif = "INSERT INTO notifications (user_id, message) VALUES (?, ?)";
                            PreparedStatement notifStmt = conn.prepareStatement(insertNotif);
                            notifStmt.setInt(1, managerId);
                            notifStmt.setString(2, "New employee " + name + " joined via Google.");
                            notifStmt.executeUpdate();
                        }
                    } catch (Exception ignore) {}
                }

                String uuid = UUID.randomUUID().toString();
                if (newUserId > 0) {
                    try {
                        String insertDevice = "INSERT INTO devices(device_uuid, user_id) VALUES (?, ?)";
                        PreparedStatement dStmt = conn.prepareStatement(insertDevice);
                        dStmt.setString(1, uuid);
                        dStmt.setInt(2, newUserId);
                        dStmt.executeUpdate();
                    } catch (Exception devErr) {}
                }
                conn.close();
                return "{\"success\": true, \"token\": \"" + uuid + "\", \"role\": \"EMPLOYEE\", \"name\": \"" + escapeJson(name) + "\"}";
            } catch (Exception e) {
                try { conn.close(); } catch (Exception ignored) {}
                System.err.println("[Google Emp Signup Error] " + e.getMessage());
                return "{\"success\": false, \"message\": \"Registration failed due to a server error. Please try again.\"}";
            }
        }

        // In-memory mode (no database configured or reachable)
        UserRecord existing = usersByEmail.get(safeEmail);
        OrgRecord org = orgsByCode.get(safeCode.toUpperCase());
        if (org == null) {
            for (OrgRecord o : orgsById.values()) {
                if (o.orgCode.equalsIgnoreCase(safeCode)) {
                    org = o;
                    break;
                }
            }
        }
        if (org == null) {
            return "{\"success\": false, \"message\": \"Invalid Organization Code. Please verify with your manager.\"}";
        }

        if (existing != null) {
            if (existing.orgId == org.orgId) {
                String uuid = UUID.randomUUID().toString();
                devicesToUserId.put(uuid, existing.userId);
                return "{\"success\": true, \"token\": \"" + uuid + "\", \"role\": \"" + existing.role + "\", \"name\": \"" + escapeJson(existing.name) + "\"}";
            } else {
                return "{\"success\": false, \"message\": \"This Google email is already registered with another organization.\"}";
            }
        }

        UserRecord newUser = new UserRecord(nextUserId++, name, safeEmail,
                PasswordUtil.hashPassword(UUID.randomUUID().toString()), "EMPLOYEE", org.orgId);
        usersByEmail.put(safeEmail, newUser);
        usersById.put(newUser.userId, newUser);
        String uuid = UUID.randomUUID().toString();
        devicesToUserId.put(uuid, newUser.userId);

        // Notify manager
        for (UserRecord u : usersById.values()) {
            if (u.orgId == org.orgId && "ADMIN".equals(u.role)) {
                NotifRecord n = new NotifRecord(u.userId, "New employee " + name + " joined via Google.",
                        System.currentTimeMillis());
                notifs.add(n);
            }
        }
        return "{\"success\": true, \"token\": \"" + uuid + "\", \"role\": \"EMPLOYEE\", \"name\": \"" + escapeJson(name) + "\"}";
    }


    public static boolean sendInvites(String sessionCode, List<Integer> userIds) {
        if (sessionCode == null || userIds == null || userIds.isEmpty())
            return false;

        Connection conn = connect();
        if (conn != null) {
            try {
                String sql = "INSERT INTO session_invites (session_code, user_id) VALUES (?, ?)";
                try (PreparedStatement pstmt = conn.prepareStatement(sql)) {
                    for (Integer uid : userIds) {
                        pstmt.setString(1, sessionCode);
                        pstmt.setInt(2, uid);
                        pstmt.addBatch();
                    }
                    pstmt.executeBatch();
                }
                return true;
            } catch (Exception e) {
                System.err.println("Error sending invites: " + e.getMessage());
            } finally {
                try {
                    conn.close();
                } catch (Exception ignored) {
                }
            }
        }

        // Fallback
        for (Integer uid : userIds) {
            pendingInvites.computeIfAbsent(uid, k -> new java.util.ArrayList<>()).add(sessionCode);
        }
        return true;
    }

    public static List<String> getPendingInvites(String token) {
        List<String> invites = new java.util.ArrayList<>();
        if (token == null || token.isEmpty())
            return invites;

        Connection conn = connect();
        if (conn != null) {
            try {
                String sql = "SELECT s.session_code FROM session_invites s " +
                        "JOIN devices d ON s.user_id = d.user_id " +
                        "WHERE d.device_uuid = ? AND s.status = 'PENDING'";
                try (PreparedStatement ps = conn.prepareStatement(sql)) {
                    ps.setString(1, token);
                    ResultSet rs = ps.executeQuery();
                    while (rs.next()) {
                        invites.add(rs.getString("session_code"));
                    }
                }
                return invites;
            } catch (Exception e) {
                System.err.println("Error getting pending invites: " + e.getMessage());
            } finally {
                try {
                    conn.close();
                } catch (Exception ignored) {
                }
            }
        }

        // Fallback
        Integer userId = devicesToUserId.get(token);
        if (userId != null) {
            List<String> userInvites = pendingInvites.get(userId);
            if (userInvites != null) {
                invites.addAll(userInvites);
            }
        }
        return invites;
    }

    public static void clearInvite(String token, String sessionCode) {
        if (token == null || token.isEmpty() || sessionCode == null || sessionCode.isEmpty())
            return;

        Connection conn = connect();
        if (conn != null) {
            try {
                String sql = "UPDATE session_invites s SET status = 'ACCEPTED' " +
                        "FROM devices d " +
                        "WHERE s.user_id = d.user_id AND d.device_uuid = ? AND s.session_code = ?";
                try (PreparedStatement ps = conn.prepareStatement(sql)) {
                    ps.setString(1, token);
                    ps.setString(2, sessionCode);
                    ps.executeUpdate();
                }
            } catch (Exception e) {
                System.err.println("Error clearing invite: " + e.getMessage());
            } finally {
                try {
                    conn.close();
                } catch (Exception ignored) {
                }
            }
        } else {
            // Fallback
            Integer userId = devicesToUserId.get(token);
            if (userId != null) {
                List<String> userInvites = pendingInvites.get(userId);
                if (userInvites != null) {
                    userInvites.remove(sessionCode);
                }
            }
        }
    }
}
