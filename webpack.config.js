import path from "path";
import { fileURLToPath } from "url";
import MiniCssExtractPlugin from "mini-css-extract-plugin";
import HtmlWebpackPlugin from "html-webpack-plugin";
import CopyWebpackPlugin from "copy-webpack-plugin";
import webpack from "webpack";
import dotenv from "dotenv";
import {
  APP_EDITOR_ZOOM_CONFIG,
  APP_UI_ZOOM_CONFIG,
  APP_ZOOM_STORAGE_KEYS,
} from "./src/library/appZoom.js";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export default {
  entry: ["./src/index.js"],
  output: {
    path: path.resolve(__dirname, "./dist"),
    publicPath: "/",
    filename: "bundle.js",
    sourceMapFilename: "bundle.js.map",
  },
  resolve: {
    extensions: ["*", ".js", ".jsx"],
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
        appZoomConfig: {
          ui: APP_UI_ZOOM_CONFIG,
          editor: APP_EDITOR_ZOOM_CONFIG,
        },
        appZoomStorageKeys: APP_ZOOM_STORAGE_KEYS,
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
  ],
  devServer: {
    port: 3000,
    hot: true,
    historyApiFallback: true,
    proxy: {
      "/api": {
        target: "http://localhost:8080",
        changeOrigin: true,
      },
    },
  },
  module: {
    rules: [
      {
        test: /\.(js|jsx)$/,
        exclude: /node_modules/,
        use: {
          loader: "babel-loader",
          options: {
            presets: ["@babel/preset-env"],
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
