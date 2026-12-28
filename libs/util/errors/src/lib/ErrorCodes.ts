export const UI_ERROR_CODES = {
  codecDecode: 'UI0001',
  codecEncode: 'UI0002',
  deploymentFallback: 'UI0003',
  invocationNotFound: 'UI0004',
  queryUnreachable: 'UI0005',
  queryTimeout: 'UI0006',
  queryFailed: 'UI0007',
} as const;

export const ERROR_CODES: Record<string, { summary: string; help?: string }> = {
  UI0001: {
    summary: 'Couldn’t decode this payload. Showing the original value.',
  },
  UI0002: {
    summary: 'Couldn’t encode this payload.',
  },
  UI0003: {
    summary:
      'Using the latest deployment, so values may not match the original format.',
  },
  UI0004: {
    summary: 'Invocation not found or no longer available.',
    help: `The ID is wrong, or the invocation completed and was removed.

Restate keeps a completed invocation until its retention ends:

* **Workflow runs:** workflow retention
* **Requests with an idempotency key:** idempotency retention. New clusters add a key to HTTP requests that have none.
* **All other invocations:** journal retention

[How to change retention](https://docs.restate.dev/services/configuration#retention-of-completed-invocations)`,
  },
  UI0005: {
    summary: 'Couldn’t reach the Restate server.',
  },
  UI0006: {
    summary: 'The Restate server did not respond in time.',
  },
  UI0007: {
    summary: 'The UI failed while handling this request.',
  },
  META0003: {
    summary: 'Restate couldn’t discover the services at this endpoint.',
    help: `Make sure that:

* The URI or ARN is correct
* The deployment is running
* Restate can reach it at that URI or ARN
* Any authentication it needs is set in \`additional_headers\``,
  },
  META0004: {
    summary: 'A deployment with this URI or ARN is already registered.',
    help: `A deployment is immutable, so give each new version its own URI or ARN.

You can overwrite the existing one with \`"force": true\`, but this can leave in-flight invocations with an unrecoverable error.

See [versioning](https://docs.restate.dev/services/versioning).`,
  },
  META0005: {
    summary: 'This service name is reserved.',
    help: `Names that start with \`restate\` and the name \`openapi\` are reserved. Rename the service and register the deployment again.`,
  },
  META0006: {
    summary:
      'This deployment changes the type of a service that is already registered.',
    help: `A service must keep its type (Service, Virtual Object or Workflow) between versions. Use a different name for the new service. Registering it despite the breaking change can lose data.

See [versioning](https://docs.restate.dev/services/versioning).`,
  },
  META0009: {
    summary: 'The provided subscription is invalid.',
    help: `Subscriptions should have:

* A \`source\` field in the format of \`kafka://<CLUSTER_NAME>/<TOPIC_NAME>\`. When registering, the Kafka cluster should be configured in the Restate configuration.
* A \`sink\` field in the format of \`service://<service_NAME>/<HANDLER_NAME>\`. When registering, service and handler should be available already in the registry, meaning they have been previously registered.
* Additional constraints may apply depending on the sink service type.

Please look at the Kafka [documentation](https://docs.restate.dev/guides/kafka-quickstart) for more details on subscriptions and event handlers.`,
  },
  META0010: {
    summary:
      'Trying to open meta storage directory, configured via `meta.storage_path`, which contains incompatible data.',
    help: `This indicates that your data was written with a different Restate version than you are running right now.

Suggestions:

* Up/Downgrade your Restate server to the requested version.
* Migrate your data to the requested version by running the migration scripts.
* Wipe your meta storage directory to start afresh via \`rm -rf <BASE_DIR>/<NODE_NAME>/local-metadata-store\`.
* Configure a different meta storage directory via \`meta.storage_path\`.`,
  },
  META0011: {
    summary:
      'Non-empty meta storage directory, configured via `meta.storage_path`, is missing the version file.',
    help: `This indicates data corruption or that the data has been written with an incompatible Restate version < 0.8.

Suggestions:

* Wipe your meta storage directory to start afresh via \`rm -rf <BASE_DIR>/<NODE_NAME>/local-metadata-store\`.
* Configure a different meta storage directory via \`meta.storage_path\`.
* Downgrade your Restate server to {'<='} 0.7.`,
  },
  META0012: {
    summary:
      'This Restate server does not support the service protocol versions of the SDK.',
    help: `Check [which SDK and server versions work together](https://docs.restate.dev/server/upgrading#service-compatibility), then change one of them.`,
  },
  META0013: {
    summary: 'The endpoint sent a discovery response that Restate cannot read.',
    help: `* Check that the endpoint serves a Restate service.
* Check [which SDK and server versions work together](https://docs.restate.dev/server/upgrading#service-compatibility), then change one of them.`,
  },
  META0014: {
    summary: 'Discovery failed. The endpoint may support only HTTP/1.1.',
    help: `This happens with local dev servers of FaaS platforms, such as \`wrangler dev\`. Register them with HTTP/1.1 (\`--use-http1.1\` in the CLI).

In production these platforms usually support HTTP/2, so you should not need it there.`,
  },
  META0015: {
    summary:
      'The SDK uses bidirectional mode, but this connection does not support it.',
    help: `Lambda supports only request-response mode. Configure the endpoint to announce that mode on discovery.`,
  },
  META0016: {
    summary:
      'The new endpoint supports other service protocol versions than the deployment it updates.',
    help: `Use the same SDK minor version as the existing deployment, or register a new deployment.

An update must also keep all services, their types and their handlers, or in-flight invocations can fail.

See [versioning](https://docs.restate.dev/services/versioning).`,
  },
  META0017: {
    summary:
      'Two or more deployments already use this URI or ARN, so Restate cannot tell which one to overwrite.',
    help: `This happens after an in-place update (\`PUT /deployments/{deployment_id}\`) points a deployment at the address of another one. Delete one of them (\`DELETE /deployments/{deployment_id}\`), then try again.

See [versioning](https://docs.restate.dev/services/versioning).`,
  },
  RT0001: {
    summary:
      'Restate stopped this attempt because it reached the abort timeout or its memory limit.',
    help: `* **Abort timeout:** the handler sent nothing to Restate for too long. Look for a deadlock or a blocking call. If the handler needs more time, [raise the timeout](https://docs.restate.dev/services/configuration#timeouts).
* **Memory limit:** raise \`worker.invoker.per-invocation-memory-limit\`.`,
  },
  RT0002: {
    summary: 'Cannot start Restate because the configuration cannot be parsed.',
    help: `Check the configuration file and the environment variables provided.

For a complete list of configuration options, and a sample configuration, check https://docs.restate.dev/references/server-config`,
  },
  RT0003: {
    summary: 'The service sent a message larger than the message size limit.',
    help: `* Look for very large state values, payloads or \`ctx.run\` results.
* Or raise \`worker.invoker.message-size-limit\`. Restate may need more memory then.`,
  },
  RT0004: {
    summary:
      'Failed starting process because it could not bind to configured address.',
    help: `This happens usually if another process has already bound to this address.

Suggestions:

* Select an address that is free.
* Stop the process that has bound to the specified address.
* Make sure you have the permissions to bind to the configured port. Some operating systems require admin/root privileges to bind to ports lower than 1024.`,
  },
  RT0005: {
    summary: 'Failed opening RocksDB, because the db file is currently locked.',
    help: `This happens usually if another process still holds the lock.

Suggestions:

* Check no other Restate process is running and using the same db file.
* Configure a different RocksDB storage directory via \`worker.storage_rocksdb.path\`.`,
  },
  RT0006: {
    summary: 'Something unexpected went wrong while invoking the service.',
    help: `The logs of the service and of the Restate server may show the cause.`,
  },
  RT0007: {
    summary: 'The service failed with an error that can be retried.',
    help: `Restate retries from the last completed step, as the retry policy allows.

* Check the service logs for details such as the stack trace.
* Read [how to handle errors](https://docs.restate.dev/guides/error-handling) in services.`,
  },
  RT0009: {
    summary:
      'Trying to open worker storage directory, configured via `worker.storage_rocksdb.path`, which contains no storage format version information.',
    help: `This indicates data corruption or that the data has been written with an incompatible Restate version < 0.8.

Suggestions:

* Wipe your meta storage directory to start afresh via \`rm -rf <BASE_DIR>/<NODE_NAME>/db\`.
* Configure a different worker storage directory via \`worker.storage_rocksdb.path\`.
* Downgrade your Restate server to < 0.8.`,
  },
  RT0010: {
    summary: 'Network error while calling the service.',
    help: `Possible causes:

* The service is down or restarting
* A firewall or network policy blocks Restate
* The service runs at a different address than the registered one`,
  },
  RT0011: {
    summary: 'No deployment found for this service.',
    help: `The service or its deployment was probably removed while this invocation still needed it. Check that the deployment still exists.`,
  },
  RT0012: {
    summary:
      'Restate and the service did not understand each other (protocol violation).',
    help: `The SDK and server versions may be incompatible, or something else answered, such as a proxy. If the error persists, it may be an SDK bug: [report it](https://github.com/restatedev/restate/issues).`,
  },
  RT0013: {
    summary:
      'The SDK and this Restate server have no service protocol version in common.',
    help: `Check [which SDK and server versions work together](https://docs.restate.dev/server/upgrading#service-compatibility). Then register a deployment with a compatible SDK, or change the server version.`,
  },
  RT0014: {
    summary:
      'This invocation started with a service protocol version that the server does not support.',
    help: `An invocation cannot switch to another protocol version. Run a server version that supports it, or kill the invocation.`,
  },
  RT0015: {
    summary:
      'The SDK no longer supports the service protocol version it was registered with.',
    help: `The SDK was probably upgraded without registering a new deployment.

* **In-flight invocations:** go back to the previous SDK version.
* **New invocations:** [register a new deployment](https://docs.restate.dev/services/versioning#manual-versioning) at a new endpoint. Its SDK must be [compatible with this server](https://docs.restate.dev/server/upgrading#service-compatibility).`,
  },
  RT0016: {
    summary:
      'Journal mismatch: on replay, the handler took different steps than the ones in its journal.',
    help: `Either the code changed without registering a new deployment, or the handler is not deterministic. Common mistakes:

* Branching on a value that \`ctx.run\` did not record, such as the current time or an HTTP response
* Passing a random value or the current time to a \`Context\` operation, for example as a state key
* Calling \`Context\` operations while iterating over a collection without a fixed order, such as a hash map

Read more about [versioning](https://docs.restate.dev/services/versioning) and [recording non-deterministic steps](https://docs.restate.dev/foundations/actions).`,
  },
  RT0017: {
    summary: 'Restate rejected a journal entry because a precondition failed.',
    help: `Restate dropped this entry and the ones after it, and retries from the last recorded entry.

The SDK usually checks preconditions itself. If the error persists, [report a bug](https://github.com/restatedev/restate/issues).`,
  },
  RT0018: {
    summary: 'This invocation called a handler that does not exist.',
    help: `* **If the handler is registered,** ignore this error. It goes away once the whole cluster knows the handler.
* **If it is not,** register it so that this invocation can continue.`,
  },
  RT0019: {
    summary: 'The service rejected the request as too large.',
    help: `Serverless platforms such as Vercel limit the payload size.

* Look for large state values or \`ctx.run\` results.
* Or ask the provider for a higher limit.`,
  },
  RT0020: {
    summary:
      'This service runs on a deprecated service protocol version, so Restate rejects new requests to it.',
    help: `Upgrade the SDK and register the service as a new deployment.`,
  },
  RT0021: {
    summary:
      'The inactivity timeout has no effect in request-response mode, such as on Lambda or over HTTP/1.1.',
  },
  RT0022: {
    summary:
      'The configured retention is above the maximum of the server, so the maximum applies.',
  },
  RT0023: {
    summary:
      'Restate is being rate limited: the service, or something in front of it, returned 429 Too Many Requests or 503 Service Unavailable.',
    help: `Usually you don't need to do anything: Restate waits as long as the \`Retry-After\` header asks. If it keeps happening:

* The retry policy may be too aggressive for this service.
* A gateway or load balancer in front of the service may be misconfigured.
* A provider such as Cloud Run or Vercel may be enforcing the quota of your account.`,
  },
  RT0024: {
    summary: 'Invalid scope or limit key.',
    help: `* **Scope:** up to 36 characters: letters, digits, \`_\`, \`.\` and \`-\`.
* **Limit key:** one level (\`foo\`) or two (\`foo/bar\`), each with the same rules as a scope. It works only together with a scope.

See [flow control](https://docs.restate.dev/services/flow-control).`,
  },
  RT0025: {
    summary:
      'This invocation waits on futures (promises) nested deeper than the limit.',
    help: `Each combinator, such as \`all\` or \`race\`, adds one level. The limit is \`worker.invoker.max-awaited-future-depth\`, 1000 by default.

Look for a loop or recursion that keeps wrapping futures. Restate **paused** the invocation, so resume it after the fix.`,
  },
};
