import { Request, Response, NextFunction } from "express";
import {
  tracer,
  extractTraceContext,
  injectTraceContext,
  setActiveContext,
} from "./tracing.js";
import { context as otelContext, SpanStatusCode } from "@opentelemetry/api";

/**
 * Express middleware for distributed tracing.
 *
 * - Extracts trace context from incoming request headers
 * - Creates a span for the HTTP request
 * - Injects trace context into outgoing response headers
 */
export function tracingMiddleware() {
  return (req: Request, res: Response, next: NextFunction) => {
    try {
      // Extract trace context from incoming request headers
      const incomingContext = extractTraceContext(
        req.headers as Record<string, string | string[] | undefined>
      );

      // Run the rest of the request in the extracted context
      otelContext.with(incomingContext, () => {
        const span = tracer().startSpan(`${req.method} ${req.path}`, {
          attributes: {
            "http.method": req.method,
            "http.url": req.url,
            "http.target": req.path,
            "http.host": req.hostname,
            "http.scheme": req.protocol,
            "http.user_agent": req.get("user-agent"),
          },
        });

        // Inject trace context into response headers
        const responseHeaders: Record<string, string> = {};
        injectTraceContext(responseHeaders);
        Object.entries(responseHeaders).forEach(([key, value]) => {
          try {
            res.setHeader(key, value);
          } catch (err) {
            console.warn(`[tracing] Failed to set response header '${key}':`, err);
          }
        });

        // Capture response details
        const originalSend = res.send;
        res.send = function (data: any) {
          try {
            span.setAttributes({
              "http.status_code": res.statusCode,
            });

            if (res.statusCode >= 400) {
              span.setStatus({
                code: SpanStatusCode.ERROR,
                message: `HTTP ${res.statusCode}`,
              });
            } else {
              span.setStatus({ code: SpanStatusCode.OK });
            }

            span.end();
          } catch (err) {
            console.warn("[tracing] Error closing span:", err);
          }
          return originalSend.call(this, data);
        };

        next();
      });
    } catch (err) {
      console.error("[tracing] Middleware error:", err);
      next();
    }
  };
}
