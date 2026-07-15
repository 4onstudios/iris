# Safety Middleware - Usage Guide

## Overview

The safety middleware automatically detects and redacts sensitive information (PII and secrets) before passing data to LLM providers. This protects against accidental exposure of:

- **PII**: emails, phone numbers, credit cards, SSNs, IP addresses
- **Secrets**: API keys (OpenAI, Anthropic, AWS, GitHub, Stripe, HuggingFace), JWT tokens

## Architecture

```
User Input → Safety Middleware → Redact PII/Secrets → LLM Provider
                ↓
         Audit Logging
         (no raw data)
```

## Implementation Status

### ✅ Completed

1. **Safety Middleware Library** (`src/library/safetyMiddleware.ts`)

   - PII detection patterns (email, phone, credit card, SSN, IP)
   - Secret detection patterns (API keys, tokens)
   - Redaction function with position tracking
   - Higher-order wrapper for LLM handlers
   - Audit logging (redaction-only, no raw data)

2. **ChatGPT Integration** (`src/api/chatgpt.ts`)

   - All requests wrapped with safety middleware
   - Blocks on secret detection (configurable)
   - Allows PII with warnings (configurable)
   - User-friendly error messages

3. **Knowledge Graph Integration** (`src/library/knowledgeGraph.ts`)
   - Redaction before content indexing
   - Safe storage in knowledge nodes
   - Never stores original sensitive data
   - Audit logging for redacted nodes

## Usage Examples

### Basic Usage

```javascript
import { createSafeLLM } from "../library/safetyMiddleware";

// Your raw LLM function
const rawLLM = async (req) => {
  // Call your LLM provider
  return { content: response.text };
};

// Wrap with safety
const safeLLM = createSafeLLM(rawLLM, {
  blockOnSecrets: true, // Block if secrets detected
  blockOnPII: false, // Allow PII with redaction
});

// Use it
const result = await safeLLM({
  messages: [
    {
      role: "user",
      content: "Email me at john@example.com with key sk-123...",
    },
  ],
});
// → content will have: "Email me at [REDACTED:email] with key [REDACTED:openai_key]"
```

### Advanced Configuration

```javascript
import { withSafetyMiddleware } from "../library/safetyMiddleware";

const safeLLM = withSafetyMiddleware(rawLLM, {
  blockOnSecrets: true,
  blockOnPII: false,

  // Custom audit handler
  onAudit: (event) => {
    console.log("Redaction audit:", {
      timestamp: event.timestamp,
      count: event.redactionCount,
      types: event.redactionTypes,
      hasSecrets: event.hasSecrets,
      hasPII: event.hasPII,
    });
  },

  // Custom block handler
  onBlock: (event) => {
    console.error("Request blocked:", event.reason);
    // Send to monitoring service
  },
});
```

### Manual Redaction

```javascript
import { redact, redactMessages } from "../library/safetyMiddleware";

// Single text
const { output, redactions } = redact("Email: john@example.com");
// → output: "Email: [REDACTED:email]"
// → redactions: [{ type: 'email', value: 'john@example.com', position: 7, ... }]

// Message array
const { safeMessages, totalRedactions } = redactMessages([
  { role: "user", content: "My key is sk-123..." },
]);
```

## Configuration Options

| Option           | Type     | Default | Description                                 |
| ---------------- | -------- | ------- | ------------------------------------------- |
| `blockOnSecrets` | boolean  | `false` | Throw error if secrets detected             |
| `blockOnPII`     | boolean  | `false` | Throw error if PII detected                 |
| `onAudit`        | function | `null`  | Callback for redaction events (no raw data) |
| `onBlock`        | function | `null`  | Callback when request blocked               |

## Detected Patterns

### PII Patterns

- Email addresses
- Phone numbers (US format)
- Credit card numbers
- Social Security Numbers (SSN)
- IP addresses

### Secret Patterns

- OpenAI API keys (`sk-...`)
- Anthropic API keys (`sk-ant-...`)
- AWS access keys (`AKIA...`)
- AWS secret keys
- JWT tokens
- GitHub tokens (`ghp_...`, `gho_...`, `ghu_...`, `ghs_...`)
- Stripe keys (`sk_live_...`, `sk_test_...`)
- HuggingFace keys (`hf_...`)

## Error Handling

```javascript
try {
  const result = await safeLLM({ messages });
} catch (error) {
  if (error.code === "SECURITY_BLOCK_SECRETS") {
    // Secrets detected - inform user
    console.error("Request blocked: contains API keys or tokens");
  } else if (error.code === "SECURITY_BLOCK_PII") {
    // PII detected - inform user
    console.error("Request blocked: contains personal information");
  }
}
```

## Integration Points

### 1. LLM API Calls

✅ **Implemented** in `src/api/chatgpt.ts`

- All OpenAI requests pass through safety middleware
- Blocks on secrets by default
- Redacts PII with warnings

### 2. Knowledge Graph

✅ **Implemented** in `src/library/knowledgeGraph.ts`

- Content redacted before node creation
- Safe storage in graph
- Metadata tracks redaction status

### 3. Agent System (Future)

⚠️ **Recommended**: Add middleware to agent message processing

- Redact before tool execution
- Redact before memory storage
- Audit tool outputs

## Best Practices

1. **Fail Closed**: Always block on secrets (set `blockOnSecrets: true`)
2. **Audit Everything**: Log redactions (without raw data) for compliance
3. **User Education**: Inform users when content is redacted
4. **Regular Updates**: Update patterns as new threats emerge
5. **Testing**: Test with sample sensitive data regularly

## Testing

```javascript
// Test with sample data
const testCases = [
  "Email me at test@example.com",
  "My API key is sk-1234567890abcdefghij",
  "Call me at 555-123-4567",
  "Card: 4532-1234-5678-9010",
];

testCases.forEach((text) => {
  const { output, redactions } = redact(text);
  console.log("Input:", text);
  console.log("Output:", output);
  console.log("Redacted:", redactions.length, "items\n");
});
```

## Future Enhancements

1. **Stronger Libraries**: Replace regex with ML-based detectors

   - Microsoft Presidio
   - AWS Comprehend PII Detection
   - Google Cloud DLP API

2. **Custom Patterns**: Allow runtime pattern registration
3. **Reversible Redaction**: Store encrypted mapping for audit trails
4. **Contextual Detection**: Detect secrets based on context, not just patterns
5. **Rate Limiting**: Throttle requests with high redaction rates

## Compliance Notes

- **GDPR**: Helps prevent PII leakage to third-party LLM providers
- **SOC 2**: Audit logs support compliance requirements
- **HIPAA**: Blocks medical information (with custom patterns)
- **PCI DSS**: Blocks credit card numbers

## Security Warnings

⚠️ **This middleware is a defense layer, not a complete solution:**

1. It may have false negatives (missed patterns)
2. Regex patterns can be bypassed with obfuscation
3. Context-based secrets may not be detected
4. Always educate users about data safety

🔒 **Never rely solely on automated detection. Implement:**

- User education about sensitive data
- Input validation at UI level
- Regular security audits
- Encryption at rest and in transit

## Support

For issues or enhancements:

1. Check pattern definitions in `src/library/safetyMiddleware.ts`
2. Review audit logs for detection patterns
3. Add custom patterns for your use case
4. Consider upgrading to ML-based detection

---

**Last Updated**: 2026-06-09
**Version**: 1.1.0

## Contributing to This Document

Documentation improvements are welcome.

- Keep code-path references synced with current TypeScript source files
- When changing detection behavior, update examples and implementation status together
- Submit documentation fixes through pull requests with a concise rationale
