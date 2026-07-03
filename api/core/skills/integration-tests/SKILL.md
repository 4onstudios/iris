---
name: integration-tests
description: Generate multi-layer integration tests with TestContainers, smoke tests, and behavioral validation.
---

# Integration Tests Skill

Create comprehensive integration tests across multiple layers.

## Capabilities

- **Layer 1 (TestContainers)**: Docker-based service testing
- **Layer 2 (Smoke Tests)**: Basic functionality verification
- **Layer 3 (Azure Integration)**: Cloud service testing
- **Layer 4 (Behavioral)**: End-to-end workflow validation

## When to Use

Use this skill when the user asks to:

- "Add integration tests to this project"
- "Create Layer 1 tests with TestContainers"
- "Generate smoke tests"
- "Add Azure integration tests"
- "Create behavioral tests for this workflow"

## Test Layers

### Layer 1: TestContainers

- Database container tests
- Message queue tests
- Cache service tests
- External API mocking

### Layer 2: Smoke Tests

- Happy path validation
- Critical feature checks
- Basic error handling
- Performance baseline

### Layer 3: Azure Integration

- Azure resource deployment
- Service connectivity
- Authentication flows
- Managed identity testing

### Layer 4: Behavioral

- End-to-end workflows
- User scenarios
- Integration between components
- Data consistency checks

## Workflow

1. Analyze code structure
2. Identify integration points
3. Generate test skeletons
4. Implement assertions
5. Set up test fixtures
6. Configure containers/services
7. Add CI/CD integration
8. Verify all tests pass

## Best Practices

- Use realistic test data
- Clean up resources after tests
- Parallel execution where possible
- Clear test naming
- Document test scenarios
- Keep tests focused
