/**
 * Next.js runtime instrumentation hook (zero external service required).
 * Logs structured startup readiness and provides an extension point for OTLP tracing if enabled later.
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { logInfo } = await import("@/lib/server/logger");
    logInfo("server_startup", {
      runtime: "nodejs",
      nodeEnv: process.env.NODE_ENV ?? "development",
      cronProtected: Boolean(process.env.CRON_SECRET?.trim()),
      otelConfigured: Boolean(process.env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim()),
    });
  }
}
