import { NodeTracerProvider } from "@opentelemetry/sdk-trace-node";
import {
  SimpleSpanProcessor,
  BatchSpanProcessor,
} from "@opentelemetry/sdk-trace-node";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import {
  ConsoleSpanExporter,
  SpanExporter,
} from "@opentelemetry/sdk-trace-node";
import {
  W3CTraceContextPropagator,
  W3CTraceStatePropagator,
} from "@opentelemetry/core";
import {
  CompositePropagator,
  defaultTextMapGetter,
  defaultTextMapSetter,
} from "@opentelemetry/core";
import { Resource } from "@opentelemetry/resources";
import {
  SemanticResourceAttributes,
  TelemetrySDKLanguageValues,
} from "@opentelemetry/semantic-conventions";
import {
  context as otelContext,
  trace as otelTrace,
  Context,
  Span,
  SpanStatusCode,
} from "@opentelemetry/api";

// ─── Globals ────────────────────────────────────────────────────────────

let _tracerProvider: NodeTracerProvider | null = null;
let _propagator: CompositePropagator | null = null;

export function getTracerProvider(): NodeTracerProvider {
  if (!_tracerProvider) {
    throw new Error(
      "Tracer provider not initialized. Call initTracing() first."
    );
  }
  return _tracerProvider;
}

export const tracer = () => getTracerProvider().getTracer("@tcl/shared");

// ─── Initialization ─────────────────────────────────────────────────────

export async function initTracing(serviceName: string): Promise<void> {
  const isProduction = process.env.NODE_ENV === "production";
  const otlpEndpoint =
    process.env.OTEL_EXPORTER_OTLP_ENDPOINT || "http://localhost:4318";

  // Create exporter based on environment
  let exporter: SpanExporter;
  if (isProduction && process.env.OTEL_ENABLED !== "false") {
    exporter = new OTLPTraceExporter({
      url: `${otlpEndpoint}/v1/traces`,
    });
  } else {
    exporter = new ConsoleSpanExporter();
  }

  // Create resource
  const resource = Resource.default().merge(
    new Resource({
      [SemanticResourceAttributes.SERVICE_NAME]: serviceName,
      [SemanticResourceAttributes.SERVICE_VERSION]: process.env.VERSION || "1.0.0",
      [SemanticResourceAttributes.TELEMETRY_SDK_LANGUAGE]:
        TelemetrySDKLanguageValues.NODEJS,
    })
  );

  // Create tracer provider
  _tracerProvider = new NodeTracerProvider({
    resource,
  });

  // Add span processor
  if (isProduction && process.env.OTEL_ENABLED !== "false") {
    _tracerProvider.addSpanProcessor(new BatchSpanProcessor(exporter));
  } else {
    _tracerProvider.addSpanProcessor(new SimpleSpanProcessor(exporter));
  }

  // Set global tracer provider
  otelTrace.setGlobalTracerProvider(_tracerProvider);

  // Create propagator
  _propagator = new CompositePropagator({
    propagators: [
      new W3CTraceContextPropagator(),
      new W3CTraceStatePropagator(),
    ],
  });

  console.log(`[tracing] Initialized for service: ${serviceName}`);
}

// ─── Trace Context Injection/Extraction ─────────────────────────────────

/** Case-insensitive getter for W3C headers */
const caseInsensitiveGetter = {
  keys: (carrier: Record<string, unknown>) => {
    return Object.keys(carrier).map((k) => k.toLowerCase());
  },
  get: (carrier: Record<string, unknown>, key: string) => {
    const lowerKey = key.toLowerCase();
    for (const [k, v] of Object.entries(carrier)) {
      if (k.toLowerCase() === lowerKey) {
        if (typeof v === "string") return v;
        if (Array.isArray(v) && v.length > 0 && typeof v[0] === "string")
          return v[0];
      }
    }
    return undefined;
  },
};

export function injectTraceContext(carrier: Record<string, string>): void {
  if (!_propagator) {
    throw new Error("Tracer provider not initialized. Call initTracing() first.");
  }
  _propagator.inject(otelContext.active(), carrier, defaultTextMapSetter);
}

export function extractTraceContext(
  carrier: Record<string, string | string[] | undefined>
): Context {
  if (!_propagator) {
    throw new Error("Tracer provider not initialized. Call initTracing() first.");
  }
  // Normalize carrier to lowercase keys for case-insensitive matching
  const normalizedCarrier: Record<string, string | string[] | undefined> = {};
  for (const [key, value] of Object.entries(carrier)) {
    normalizedCarrier[key.toLowerCase()] = value;
  }
  return _propagator.extract(otelContext.active(), normalizedCarrier, caseInsensitiveGetter);
}

export function getActiveSpan(): Span | undefined {
  return otelTrace.getActiveSpan();
}

export function getCurrentContext(): Context {
  return otelContext.active();
}

export function setActiveContext(ctx: Context): void {
  otelContext.with(ctx, () => {
    // Context is set for the current scope
  });
}

// ─── Span Utilities ─────────────────────────────────────────────────────

export function recordSpanError(span: Span, error: Error): void {
  span.recordException(error);
  span.setStatus({ code: SpanStatusCode.ERROR, message: error.message });
}

export function createChildSpan(
  name: string,
  attributes?: Record<string, unknown>
) {
  const span = tracer().startSpan(name);
  if (attributes) {
    span.setAttributes(attributes);
  }
  return span;
}
