import path from "path";
import { fileURLToPath } from "url";
import MiniCssExtractPlugin from "mini-css-extract-plugin";
import HtmlWebpackPlugin from "html-webpack-plugin";
import CopyWebpackPlugin from "copy-webpack-plugin";
import webpack from "webpack";
import MonacoWebpackPlugin from "monaco-editor-webpack-plugin";
import type { Configuration as DevServerConfiguration } from "webpack-dev-server";
// @ts-ignore: dotenv types don't resolve correctly via package.json exports
import dotenv from "dotenv";
import { createAppZoomBootstrapScript } from "./src/library/appZoom";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const config: webpack.Configuration & { devServer?: DevServerConfiguration } = {
  entry: ["./src/index.tsx"],
  output: {
    path: path.resolve(__dirname, "./dist"),
    publicPath: "/",
    filename: "bundle.js",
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
      patterns: [{ from: "./public/images", to: "images" }],
    }),
    new webpack.DefinePlugin({
      "process.env.MIXPANEL_TOKENT": JSON.stringify(process.env.MIXPANEL_TOKEN),
      "process.env.APP_API": JSON.stringify(process.env.APP_API),
      "process.env.APP_STRIPE_PK": JSON.stringify(process.env.APP_STRIPE_PK),
      "process.env.OPENAI_API_KEY": JSON.stringify(process.env.OPENAI_API_KEY),
      "process.env.ANTHROPIC_API_KEY": JSON.stringify(
        process.env.ANTHROPIC_API_KEY,
      ),
      "process.env.HUGGING_API_KEY": JSON.stringify(
        process.env.HUGGING_API_KEY,
      ),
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
    port: 3000,
    hot: true,
    historyApiFallback: true,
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
  module: {
    rules: [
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
