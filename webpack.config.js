import path from "path";
import { fileURLToPath } from "url";
import MiniCssExtractPlugin from "mini-css-extract-plugin";
import HtmlWebpackPlugin from "html-webpack-plugin";
import CopyWebpackPlugin from "copy-webpack-plugin";
import webpack from "webpack";
import dotenv from "dotenv";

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
  externals: {
    // Mark Tauri modules as external so webpack doesn't try to bundle them
    "@tauri-apps/api/fs": "commonjs @tauri-apps/api/fs",
    "@tauri-apps/api/dialog": "commonjs @tauri-apps/api/dialog",
    "@tauri-apps/api/shell": "commonjs @tauri-apps/api/shell",
    "@tauri-apps/api/clipboard": "commonjs @tauri-apps/api/clipboard",
    "@tauri-apps/api/notification": "commonjs @tauri-apps/api/notification",
  },
  plugins: [
    new MiniCssExtractPlugin({
      filename: "[name].[fullhash:8].js",
      chunkFilename: "[id].[fullhash:8].js",
    }),
    new HtmlWebpackPlugin({
      inject: true,
      template: "./public/index.html",
      favicon: "./public/images/favicon.png",
    }),
    new CopyWebpackPlugin({
      patterns: [{ from: "./public/images", to: "images" }],
    }),
    new webpack.DefinePlugin({
      "process.env.MIXPANEL_TOKENT": JSON.stringify(process.env.MIXPANEL_TOKEN),
      "process.env.APP_API": JSON.stringify(process.env.APP_API),
      "process.env.APP_STRIPE_PK": JSON.stringify(process.env.APP_STRIPE_PK),
      "process.env.OPENAI_API_KEY": JSON.stringify(process.env.OPENAI_API_KEY),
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
