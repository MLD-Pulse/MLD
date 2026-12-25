package service;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

import database.DatabaseHelper;

/**
 * Sends email through Resend's HTTPS API (SMTP is not usable on DigitalOcean App Platform).
 * Settings: RESEND_API_KEY (required), MAIL_FROM (optional; its domain must be verified in Resend).
 */
public class EmailSender {

    private static final String DEFAULT_FROM = "MLD Pulse <no-reply@mldpulse.com>";

    public static boolean isConfigured() {
        String key = System.getenv("RESEND_API_KEY");
        return key != null && !key.trim().isEmpty();
    }

    /** Returns true only if Resend accepted the message. Never logs the code or the API key. */
    public static boolean sendPasswordResetCode(String to, String code) {
        String text = "Your MLD Pulse password reset code is: " + code + "\n\n"
                + "It expires in 10 minutes. Enter it on the password reset screen to choose a new password.\n\n"
                + "If you did not ask for this, you can ignore this email. Do not share this code with anyone.";
        return send(to, "Your MLD Pulse password reset code", text);
    }

    private static boolean send(String to, String subject, String text) {
        String from = System.getenv("MAIL_FROM");
        if (from == null || from.trim().isEmpty())
            from = DEFAULT_FROM;
        String json = "{\"from\":\"" + DatabaseHelper.escapeJson(from.trim())
                + "\",\"to\":[\"" + DatabaseHelper.escapeJson(to)
                + "\"],\"subject\":\"" + DatabaseHelper.escapeJson(subject)
                + "\",\"text\":\"" + DatabaseHelper.escapeJson(text) + "\"}";
        HttpURLConnection conn = null;
        try {
            // The property exists so tests can point at a local stand-in.
            conn = (HttpURLConnection) new URL(
                    System.getProperty("mld.resend.url", "https://api.resend.com/emails")).openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(5000);
            conn.setReadTimeout(10000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Authorization", "Bearer " + System.getenv("RESEND_API_KEY").trim());
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setRequestProperty("User-Agent", "mld-server/1.0");
            try (OutputStream os = conn.getOutputStream()) {
                os.write(json.getBytes(StandardCharsets.UTF_8));
            }
            int status = conn.getResponseCode();
            if (status >= 200 && status < 300)
                return true;
            String detail = "";
            try (InputStream err = conn.getErrorStream()) {
                if (err != null)
                    detail = new String(err.readNBytes(500), StandardCharsets.UTF_8);
            }
            System.err.println("[Email] Resend rejected the message (HTTP " + status + "): " + detail);
        } catch (Exception e) {
            System.err.println("[Email] Could not reach Resend: " + e.getMessage());
        } finally {
            if (conn != null)
                conn.disconnect();
        }
        return false;
    }
}
