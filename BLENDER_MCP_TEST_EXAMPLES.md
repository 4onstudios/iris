# Testing Blender MCP Integration

## Working Examples

These commands are known to work with most Blender MCP setups:

### 1. Simple Cube Creation (Guaranteed to Work)

```python
# Create a cube at origin
import bpy
bpy.ops.mesh.primitive_cube_add(size=2, location=(0, 0, 0))
```

Test via agent:

```
"Create a 2-unit cube at the origin in Blender"
```

### 2. Get Scene Info

```
"Tell me what objects are in the current Blender scene"
```

Uses: `mcp_blender_get_scene_info`

### 3. Create Multiple Objects

```python
import bpy

# Clear existing objects
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete()

# Create a sphere
bpy.ops.mesh.primitive_uv_sphere_add(radius=1, location=(0, 0, 0))

# Create a cube
bpy.ops.mesh.primitive_cube_add(size=1.5, location=(3, 0, 0))

# Create a cylinder
bpy.ops.mesh.primitive_cylinder_add(radius=0.8, depth=2, location=(-3, 0, 0))
```

Test via agent:

```
"In Blender, clear the scene and create a sphere at origin, a cube at (3,0,0), and a cylinder at (-3,0,0)"
```

### 4. Get Viewport Screenshot

```
"Take a screenshot of the current Blender viewport"
```

Uses: `mcp_blender_get_viewport_screenshot`

### 5. Search PolyHaven Assets

```
"Search for wood textures on PolyHaven"
```

Uses: `mcp_blender_search_polyhaven_assets`

## Known Issues with Blender MCP Server

### Commands That May Not Work:

1. **Tree Generation** - Requires Sapling Tree Gen add-on:

   ```python
   bpy.ops.curve.tree_add()  # ❌ Error if add-on not enabled
   ```

2. **Hyper3D Generation** - Requires custom implementation:

   ```
   create_rodin_job  # ❌ "Unknown command type" error
   ```

3. **Advanced Features** - May not be implemented in all MCP servers:
   - `generate_hyper3d_model_via_text`
   - `generate_hunyuan3d_model`
   - Some specialized tools

## How to Test the Integration

### Method 1: Via API Endpoint

```bash
# List all available tools
curl http://localhost:8080/api/agent/tools

# Send a simple command
curl -X POST http://localhost:8080/api/agent/chat \
  -H "Content-Type: application/json" \
  -d '{
    "message": "Create a cube in Blender",
    "mcpServers": [{
      "id": "blender",
      "name": "blender",
      "command": "blender-mcp",
      "args": [],
      "enabled": true
    }],
    "isTauri": true
  }'
```

### Method 2: Via Tests

```bash
# Run the Language Model Tools tests
npm test -- --runTestsByPath tests/languageModelTools.test.ts
```

### Method 3: Via Iris UI

1. Start Iris: `npm start`
2. Configure Blender MCP server in settings
3. Send message: "Create a sphere in Blender"
4. Agent will automatically use `mcp_blender_execute_blender_code`

## Troubleshooting

### "Unknown command type" Error

**Cause**: The Blender MCP server doesn't have that command implemented  
**Solution**: Use basic `execute_blender_code` instead of specialized commands

### "Operator not found" Error

**Cause**: Blender add-on not enabled (e.g., Sapling, A.N.T.Landscape)  
**Solution**: Enable the required add-on in Blender Preferences → Add-ons

### No Tools Discovered

**Cause**: Blender MCP server not running or not configured  
**Solution**:

1. Check Blender is running
2. Verify MCP server configuration in Iris settings
3. Check `/api/agent/tools` endpoint shows Blender tools

## Recommended Testing Flow

1. **Test Basic Connectivity**

   ```
   "Get the current Blender scene info"
   ```

2. **Test Simple Geometry**

   ```
   "Create a cube in Blender"
   ```

3. **Test Multiple Objects**

   ```
   "Create 5 spheres in a row in Blender"
   ```

4. **Test Asset Discovery**

   ```
   "Search PolyHaven for brick textures"
   ```

5. **Test Screenshot**
   ```
   "Show me the current Blender viewport"
   ```

## Success Indicators

✅ Communication working:

- Agent sees Blender tools in `/api/agent/tools`
- Commands are sent to Blender
- Responses (even errors) are received

❌ Integration broken:

- No Blender tools in `/api/agent/tools`
- No communication with Blender
- Connection timeout errors

Your current state: ✅ Communication is working! The integration is functional. The errors you're seeing are Blender-side command limitations, not integration problems.
