import "dotenv/config";
// Load .env.local for development overrides (if it exists)
import * as dotenv from "dotenv";
import * as fs from "fs";
const envLocalPath = ".env.local";
if (fs.existsSync(envLocalPath)) {
  dotenv.config({ path: envLocalPath, override: true });
}
import path from "path";
import { fileURLToPath } from "url";
import MiniCssExtractPlugin from "mini-css-extract-plugin";
import HtmlWebpackPlugin from "html-webpack-plugin";
import CopyWebpackPlugin from "copy-webpack-plugin";
import webpack from "webpack";
import MonacoWebpackPlugin from "monaco-editor-webpack-plugin";
import type { Configuration as DevServerConfiguration } from "webpack-dev-server";
import { createAppZoomBootstrapScript } from "./src/library/appZoom";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const appVersion = fs.readFileSync(path.resolve(__dirname, "VERSION"), "utf8").trim();

const config: webpack.Configuration & { devServer?: DevServerConfiguration } = {
  entry: ["./src/index.tsx"],
  output: {
    path: path.resolve(__dirname, "./dist"),
    publicPath: "/",
    filename: "bundle.js",
    chunkFilename: "[name].bundle.js",
    sourceMapFilename: "bundle.js.map",
  },
  resolve: {
    extensions: ["*", ".ts", ".tsx", ".js", ".jsx"],
    modules: [path.resolve(__dirname, "src"), "node_modules"],
    fullySpecified: false,
  },
  plugins: [
    new webpack.ProvidePlugin({
      React: "react",
    }),
    new MiniCssExtractPlugin({
      filename: "[name].[fullhash:8].js",
      chunkFilename: "[id].[fullhash:8].js",
    }),
    new HtmlWebpackPlugin({
      inject: true,
      template: "./public/index.html",
      favicon: "./public/images/favicon.png",
      templateParameters: {
        appZoomBootstrapScript: createAppZoomBootstrapScript(),
      },
    }),
    new CopyWebpackPlugin({
      patterns: [
        { from: "./public/images", to: "images" },
        { from: "./public/docs", to: "docs" },
        { from: "./public/loader.js.map", to: "loader.js.map" },
        { from: "./node_modules/material-icon-theme/icons", to: "material-icon-theme" },
      ],
    }),
    new webpack.DefinePlugin({
      "process.env.APP_VERSION": JSON.stringify(appVersion),
      "process.env.MIXPANEL_TOKEN": JSON.stringify(process.env.MIXPANEL_TOKEN),
      "process.env.APP_API": JSON.stringify(process.env.APP_API),
      "process.env.APP_STRIPE_PK": JSON.stringify(process.env.APP_STRIPE_PK || ""),
      "process.env.OPENAI_API_KEY": JSON.stringify(process.env.OPENAI_API_KEY || ""),
      "process.env.ANTHROPIC_API_KEY": JSON.stringify(process.env.ANTHROPIC_API_KEY || ""),
    }),
    new MonacoWebpackPlugin({
      languages: [
        "javascript",
        "typescript",
        "python",
        "java",
        "cpp",
        "c",
        "csharp",
        "css",
        "go",
        "html",
        "json",
        "kotlin",
        "markdown",
        "objective-c",
        "php",
        "ruby",
        "rust",
        "shell",
        "sql",
        "swift",
        "xml",
        "yaml",
      ],
    }),
  ],
  devServer: {
    host: "0.0.0.0",
    allowedHosts: ["tauri.localhost", ".tauri.localhost", "localhost", ".localhost"],
    port: 3000,
    hot: true,
    historyApiFallback: true,
    client: {
      overlay: {
        errors: true,
        warnings: false,
        runtimeErrors: false,
      },
    },
    static: [
      {
        directory: path.join(__dirname, "public"),
        publicPath: "/",
      },
    ],
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, PATCH, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Cache-Control": "no-store",
    },
    setupMiddlewares: (middlewares, devServer) => {
      // Intercept loader.js.map requests and return empty source map to suppress 404
      devServer?.app?.get("/loader.js.map", (_req, res) => {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ version: 3, sources: [], mappings: "" }));
      });
      return middlewares;
    },
    proxy: [
      {
        context: ["/api"],
        target: "http://localhost:8080",
        changeOrigin: true,
        proxyTimeout: 5 * 60 * 1000,
        timeout: 5 * 60 * 1000,
      },
    ],
  },
  optimization: {
    chunkIds: "named",
  },
  module: {
    rules: [
      // Allow ESM packages that ship .mjs files (e.g. react-virtuoso) to resolve
      // React's internal sub-paths like 'react/jsx-runtime' without a file extension.
      {
        test: /\.mjs$/,
        include: /node_modules/,
        type: "javascript/auto",
        resolve: {
          fullySpecified: false,
        },
      },
      {
        test: /\.js$/,
        include: /node_modules\/(?:@assistant-ui|assistant-stream|assistant-cloud)/,
        type: "javascript/auto",
        resolve: {
          fullySpecified: false,
        },
      },
      {
        test: /\.(js|jsx|ts|tsx)$/,
        exclude: /node_modules/,
        use: {
          loader: "babel-loader",
          options: {
            presets: [
              "@babel/preset-env",
              "@babel/preset-react",
              "@babel/preset-typescript",
            ],
          },
        },
        resolve: {
          fullySpecified: false,
        },
      },
      {
        test: /\.mdx$/,
        use: [
          {
            loader: "babel-loader",
            options: {
              presets: [
                "@babel/preset-env",
                "@babel/preset-react",
                "@babel/preset-typescript",
              ],
            },
          },
          {
            loader: "@mdx-js/loader",
          },
        ],
      },
      {
        test: /\.css$/i,
        use: ["style-loader", "css-loader"],
      },
      {
        test: /\.(png|svg|jpg|jpeg|gif)$/i,
        type: "asset/resource",
      },
      {
        test: /\.(woff|woff2|eot|ttf|otf)$/i,
        type: "asset/resource",
      },
    ],
  },
};

export default config;
