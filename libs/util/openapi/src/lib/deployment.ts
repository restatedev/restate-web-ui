import { isObject } from './refs.js';
import type {
  ContractBody,
  ContractHandler,
  ContractOperation,
  ContractResponse,
  HandlerMode,
  JsonSchema,
  ServiceContract,
} from './types.js';

export interface DeploymentHandler {
  name: string;
  public?: boolean | null;
  documentation?: string | null;
  metadata?: Record<string, string> | null;
  input_description?: string | null;
  input_json_schema?: unknown;
  output_description?: string | null;
  output_json_schema?: unknown;
}

function sameShape(a: DeploymentHandler, b: DeploymentHandler) {
  return (
    a.input_description === b.input_description &&
    a.output_description === b.output_description &&
    (a.documentation ?? null) === (b.documentation ?? null) &&
    JSON.stringify(a.input_json_schema ?? null) ===
      JSON.stringify(b.input_json_schema ?? null) &&
    JSON.stringify(a.output_json_schema ?? null) ===
      JSON.stringify(b.output_json_schema ?? null)
  );
}

function descriptionItems(description?: string | null) {
  if (!description) {
    return [];
  }
  const list = description.match(/^one of \[(.*)\]$/s)?.[1];
  if (list === undefined) {
    return [description];
  }
  return Array.from(list.matchAll(/"((?:[^"\\]|\\.)*)"/g), (match) =>
    String(match[1]),
  );
}

function contentTypeOf(item: string) {
  return item.startsWith('JSON') ? 'application/json' : item;
}

function withRefPrefix(value: unknown, prefix: string): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => withRefPrefix(item, prefix));
  }
  if (!isObject(value)) {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      key === '$ref' && typeof item === 'string' && item.startsWith('#')
        ? `${prefix}${item.slice(1)}`
        : withRefPrefix(item, prefix),
    ]),
  );
}

function storeSchema(
  name: string,
  schema: unknown,
  schemas: Record<string, JsonSchema>,
): JsonSchema {
  const prefix = `#/components/schemas/${name}`;
  schemas[name] = (
    schema === true ? {} : withRefPrefix(schema, prefix)
  ) as JsonSchema;
  return { $ref: prefix };
}

function handlerBody(
  handler: DeploymentHandler,
  schemas: Record<string, JsonSchema>,
): ContractBody | undefined {
  const items = descriptionItems(handler.input_description);
  const value = items.find((item) => item !== 'none');
  const hasSchema = handler.input_json_schema != null;
  if (!value && !hasSchema) {
    return undefined;
  }
  return {
    required: items.length > 1 && !items.includes('none'),
    contentType: value ? contentTypeOf(value) : 'application/json',
    schema: hasSchema
      ? storeSchema(
          `${handler.name}Request`,
          handler.input_json_schema,
          schemas,
        )
      : undefined,
  };
}

function handlerResponse(
  handler: DeploymentHandler,
  schemas: Record<string, JsonSchema>,
): ContractResponse {
  const value = descriptionItems(handler.output_description).find(
    (item) => item !== 'none',
  );
  const hasSchema = handler.output_json_schema != null;
  if (!value && !hasSchema) {
    return { status: '200', description: 'Empty', headers: [] };
  }
  return {
    status: '200',
    description: '',
    contentType: value ? contentTypeOf(value) : 'application/json',
    schema: hasSchema
      ? storeSchema(
          `${handler.name}Response`,
          handler.output_json_schema,
          schemas,
        )
      : undefined,
    headers: [],
  };
}

function renamePath(path: string, from: string, to: string) {
  const segments = path.split('/');
  const index = segments.findLastIndex(
    (segment) => segment === from || segment === encodeURIComponent(from),
  );
  if (index >= 0) {
    segments[index] = encodeURIComponent(to);
  }
  return segments.join('/');
}

const BODY_MODES: HandlerMode[] = ['call', 'send', 'scopedCall', 'scopedSend'];
const RESULT_MODES: HandlerMode[] = ['call', 'scopedCall', 'attach', 'output'];

function rebuildHandler(
  source: ContractHandler,
  handler: DeploymentHandler,
  schemas: Record<string, JsonSchema>,
): ContractHandler {
  const body = handlerBody(handler, schemas);
  const response = handlerResponse(handler, schemas);
  const modes = Object.fromEntries(
    Object.entries(source.modes).map(([mode, operation]) => {
      const next: ContractOperation = {
        ...operation,
        id: operation.id.startsWith(source.name)
          ? `${handler.name}${operation.id.slice(source.name.length)}`
          : `${handler.name}${mode}`,
        path: renamePath(operation.path, source.name, handler.name),
        summary: handler.name,
        description: handler.documentation ?? undefined,
        extensions: handler.metadata ?? {},
        body: BODY_MODES.includes(mode as HandlerMode) ? body : operation.body,
        responses: RESULT_MODES.includes(mode as HandlerMode)
          ? [
              response,
              ...operation.responses.filter(
                ({ status }) => !status.startsWith('2'),
              ),
            ]
          : operation.responses,
      };
      return [mode, next];
    }),
  );
  return {
    name: handler.name,
    description: handler.documentation ?? undefined,
    extensions: handler.metadata ?? {},
    modes,
  };
}

export function contractForHandlers(
  contract: ServiceContract,
  handlers: DeploymentHandler[],
  baseline: DeploymentHandler[],
): ServiceContract {
  const template = contract.handlers[0];
  const schemas: Record<string, JsonSchema> = {};
  const next = handlers
    .filter((handler) => handler.public !== false)
    .flatMap((handler) => {
      const current = contract.handlers.find(
        ({ name }) => name === handler.name,
      );
      const before = baseline.find(({ name }) => name === handler.name);
      if (current && before && sameShape(handler, before)) {
        return [current];
      }
      const source = current ?? template;
      return source ? [rebuildHandler(source, handler, schemas)] : [];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  const selected = {
    ...contract,
    handlers: next,
    latestDocument: contract.document,
  };
  if (Object.keys(schemas).length === 0) {
    return selected;
  }
  const components = isObject(contract.document.components)
    ? contract.document.components
    : {};
  const documentSchemas = isObject(components['schemas'])
    ? components['schemas']
    : {};
  return {
    ...selected,
    schemas: { ...contract.schemas, ...schemas },
    document: {
      ...contract.document,
      components: {
        ...components,
        schemas: { ...documentSchemas, ...schemas },
      },
    },
  };
}
