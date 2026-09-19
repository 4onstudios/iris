import React from "react";

import CliDotsSpinner from "./CliDotsSpinner";
import "../styles/Spinner.css";

export default function Spinner() {
  return (
    <div className="spinner">
      <CliDotsSpinner className="spinner-dots" label="Loading" />
    </div>
  );
}
