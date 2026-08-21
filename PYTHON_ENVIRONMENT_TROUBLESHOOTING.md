# Python Environment Troubleshooting

## Problem

When running Python scripts with heredoc syntax (e.g., `python - << 'EOF'`), you may encounter a syntax error about f-strings:

```
SyntaxError: invalid syntax
    print(f'{p}:{i}:{s}')
                       ^
```

This indicates that **Python 2** is being invoked instead of **Python 3**. F-strings were introduced in Python 3.6.

## Root Cause

Iris runs terminal commands in a subprocess with the environment inherited from when Iris was launched. If Iris is launched from a context where conda/virtualenv is not activated, it may find an older system Python instead of your configured Python 3.

## Solutions

### Option 1: Use `python3` Explicitly (Quick Fix)

Replace `python` with `python3` in your commands:

```bash
# Instead of:
python - << 'EOF'
print(f'{x}')
EOF

# Use:
python3 - << 'EOF'
print(f'{x}')
EOF
```

Iris has built-in logic to automatically replace bare `python` commands with `python3` if `python` resolves to Python 2, but this is a fallback. Being explicit is always safer.

### Option 2: Launch Iris from Conda-Activated Shell (Recommended)

If you use conda/virtualenv, activate it **before** launching Iris:

```bash
# In your terminal:
conda activate myenv    # Or: source venv/bin/activate

# Then launch Iris
iris                    # Or: npm run local
```

This ensures Iris inherits your Python 3 environment from `process.env`.

### Option 3: Check Iris Python Diagnostics

When Iris starts, it logs available Python versions:

```
✓ python → Python 3.10.9
✓ python3 → Python 3.13.7
```

or

```
✗ python → Cannot find python
✓ python3 → Python 3.13.7
```

If you see `✗ python` or a Python 2 version, that explains the issue.

## How the Automatic Fix Works

Iris includes automatic detection of Python 2 and will attempt to use `python3` instead:

1. Detects if a bare `python` command starts the shell command
2. Checks the version of that `python`
3. If it's Python 2 and `python3` is available, automatically rewrites the command to use `python3`
4. Preserves the original command if Python 3 is already in use

## For Developers

When running Iris in development mode:

```bash
# Good - conda is activated:
conda activate iris-env && npm run local

# Less reliable - no conda activation:
npm run local

# Better - explicitly use python3:
PYTHON=python3 npm run local  # If supported by your build
```

## Additional Notes

- Iris supports multiple Python versions and will attempt to detect and fix Python 2 automatically
- The heredoc syntax (`python - <<EOF`) requires shell execution
- If neither `python` nor `python3` works, verify your system has Python 3 installed: `python3 --version`
