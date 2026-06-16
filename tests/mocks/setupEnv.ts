// Ensure React loads its development build during tests so that `act()` works.
// This file is referenced by jest.setupFiles in package.json.
process.env.NODE_ENV = "test";
