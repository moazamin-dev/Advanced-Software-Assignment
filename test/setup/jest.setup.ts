import 'reflect-metadata';

process.env.TZ = 'UTC';

const originalConsoleError = console.error;
beforeEach(() => {
  console.error = (...args: unknown[]) => {
    originalConsoleError(...args);
    throw new Error(`Unexpected console.error during unit test: ${args.map(String).join(' ')}`);
  };
});

afterEach(() => {
  console.error = originalConsoleError;
});
