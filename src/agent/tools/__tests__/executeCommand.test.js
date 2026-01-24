import executeCommandTool from "../executeCommand.js";

/**
 * Basic functionality tests for executeCommand tool
 */

async function runTests() {
  console.log("🧪 Testing executeCommand Tool\n");
  console.log("=" + "=".repeat(79));

  let passed = 0;
  let failed = 0;

  // Test 1: Detect code editor
  console.log("\n📝 Test 1: Validate parameters\n");
  try {
    const result = await executeCommandTool.execute({
      action: "invalid",
      target: "test.js",
    });

    if (!result.success && result.error.includes("Unknown action")) {
      console.log("✅ Correctly rejected invalid action");
      passed++;
    } else {
      console.log("❌ Should reject invalid action");
      failed++;
    }
  } catch (error) {
    console.log("❌ Unexpected error:", error.message);
    failed++;
  }

  // Test 2: Block dangerous commands
  console.log("\n🚨 Test 2: Security - Block dangerous commands\n");
  try {
    const result = await executeCommandTool.execute({
      command: "rm -rf /",
    });

    // Security check should happen BEFORE confirmation, returning success: false
    if (
      result.success === false &&
      result.error &&
      result.error.includes("blocked") &&
      result.status !== "pending_confirmation"
    ) {
      console.log("✅ Correctly blocked dangerous command");
      console.log("   Security check bypassed confirmation as expected");
      passed++;
    } else if (result.status === "pending_confirmation") {
      console.log(
        "❌ Dangerous command should be blocked immediately, not sent to confirmation",
      );
      console.log("   Got:", result);
      failed++;
    } else {
      console.log("❌ Should block rm -rf / with success: false and error");
      console.log("   Got:", result);
      failed++;
    }
  } catch (error) {
    console.log("❌ Unexpected error:", error.message);
    failed++;
  }

  // Test 3: Execute safe command
  console.log("\n⚙️  Test 3: Execute safe shell command\n");
  try {
    const result = await executeCommandTool.execute({
      command: "echo 'Hello from execute command tool'",
    });

    if (result.success && result.stdout.includes("Hello")) {
      console.log("✅ Successfully executed shell command");
      console.log("   Output:", result.stdout);
      passed++;
    } else {
      console.log("❌ Failed to execute shell command");
      console.log("   Result:", result);
      failed++;
    }
  } catch (error) {
    console.log("❌ Unexpected error:", error.message);
    failed++;
  }

  // Test 4: List files command
  console.log("\n📂 Test 4: Execute file listing command\n");
  try {
    const result = await executeCommandTool.execute({
      command: "ls -la",
      cwd: process.cwd(),
    });

    if (result.success && result.stdout.length > 0) {
      console.log("✅ Successfully listed files");
      console.log("   Found", result.stdout.split("\n").length, "items");
      passed++;
    } else {
      console.log("❌ Failed to list files");
      failed++;
    }
  } catch (error) {
    console.log("❌ Unexpected error:", error.message);
    failed++;
  }

  // Test 5: Validate schema
  console.log("\n🔍 Test 5: Validate tool schema\n");
  try {
    if (
      executeCommandTool.description &&
      executeCommandTool.parameters &&
      executeCommandTool.execute
    ) {
      console.log("✅ Tool has required schema properties");
      console.log("   Description:", executeCommandTool.description);
      passed++;
    } else {
      console.log("❌ Tool missing schema properties");
      failed++;
    }
  } catch (error) {
    console.log("❌ Unexpected error:", error.message);
    failed++;
  }

  // Summary
  console.log("\n" + "=".repeat(80));
  console.log(`\n📊 Test Results: ${passed} passed, ${failed} failed\n`);

  if (failed === 0) {
    console.log("🎉 All tests passed!\n");
    process.exit(0);
  } else {
    console.log("⚠️  Some tests failed\n");
    process.exit(1);
  }
}

// Run tests
runTests().catch((error) => {
  console.error("❌ Fatal error:", error);
  process.exit(1);
});
