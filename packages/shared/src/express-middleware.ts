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
    // Extract trace context from incoming request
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
        },
      });

      // Inject trace context into response headers
      const responseHeaders: Record<string, string> = {};
      injectTraceContext(responseHeaders);
      Object.entries(responseHeaders).forEach(([key, value]) => {
        res.setHeader(key, value);
      });

      // Capture response details
      const originalSend = res.send;
      res.send = function (data: any) {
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
        return originalSend.call(this, data);
      };

      next();
    });
  };
}
