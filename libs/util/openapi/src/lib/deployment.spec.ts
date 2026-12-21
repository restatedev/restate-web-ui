import { parseServiceContract } from './contract.js';
import { contractForHandlers, type DeploymentHandler } from './deployment.js';
import { loadFixture } from './test-fixtures.js';

const greet: DeploymentHandler = {
  name: 'greet',
  input_description: 'application/json',
  output_description: 'application/json',
};

const greetFormal: DeploymentHandler = {
  name: 'greetFormal',
  documentation: 'Greets formally',
  input_description: 'one of ["none", "JSON \'Name\'"]',
  input_json_schema: {
    type: 'object',
    properties: { name: { $ref: '#/$defs/Name' } },
    $defs: { Name: { type: 'string' } },
  },
  output_description: 'none',
};

function greeter() {
  return parseServiceContract(loadFixture('1.8.1-ts-noschema-Greeter.json'));
}

describe('contractForHandlers', () => {
  it('keeps the handlers the latest contract already describes', () => {
    const contract = greeter();
    const next = contractForHandlers(contract, [greet], [greet]);

    expect(next.handlers).toEqual(contract.handlers);
    expect(next.schemas).toBe(contract.schemas);
  });

  it('adds a handler that only the picked deployment serves', () => {
    const contract = greeter();
    const next = contractForHandlers(contract, [greetFormal, greet], [greet]);
    expect(next.latestDocument).toBe(contract.document);
    expect(next.latestDocument).toEqual(greeter().document);
    const handler = next.handlers.find(({ name }) => name === 'greetFormal');

    expect(next.handlers.map(({ name }) => name)).toEqual([
      'greet',
      'greetFormal',
    ]);
    expect(handler?.description).toBe('Greets formally');
    expect(handler?.modes.call?.path).toBe('/restate/call/Greeter/greetFormal');
    expect(handler?.modes.send?.path).toBe('/restate/send/Greeter/greetFormal');
    expect(handler?.modes.call?.body).toEqual({
      required: false,
      contentType: 'application/json',
      schema: { $ref: '#/components/schemas/greetFormalRequest' },
    });
    expect(handler?.modes.call?.responses[0]).toMatchObject({
      status: '200',
      description: 'Empty',
    });
    expect(next.schemas['greetFormalRequest']).toEqual({
      type: 'object',
      properties: {
        name: { $ref: '#/components/schemas/greetFormalRequest/$defs/Name' },
      },
      $defs: { Name: { type: 'string' } },
    });
  });

  it('rebuilds a handler whose shape differs from the latest', () => {
    const changed = { ...greet, output_description: 'none' };
    const next = contractForHandlers(greeter(), [changed], [greet]);

    expect(next.handlers[0]?.modes.call?.responses[0]?.description).toBe(
      'Empty',
    );
  });

  it('leaves out handlers that are not public', () => {
    const next = contractForHandlers(
      greeter(),
      [greet, { ...greetFormal, public: false }],
      [greet],
    );

    expect(next.handlers.map(({ name }) => name)).toEqual(['greet']);
  });
});
