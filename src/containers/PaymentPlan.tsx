import React, { Component } from "react";

import Button from "../components/Button";

import "../styles/PaymentPlan.css";

type PaymentPlanProps = {
  label: string;
  price: number | string;
  isSelected?: boolean;
  onClick?: () => void;
  planKey: string;
  notActive?: boolean;
  features: string[];
};

export default class PaymentPlan extends Component<PaymentPlanProps> {
  constructor(props: PaymentPlanProps) {
    super(props);

    this.renderFeatures = this.renderFeatures.bind(this);
  }

  renderFeatures() {
    const { isSelected, features } = this.props;

    return features.map((feature, index) => {
      return (
        <div key={index} className="planFeature">
          <img
            src={
              isSelected
                ? "./images/checkmark_primary.png"
                : "./images/checkmark_secondary.png"
            }
          />
          <span>{feature}</span>
        </div>
      );
    });
  }

  render() {
    const {
      label,
      price,
      isSelected,
      onClick,
      planKey,
      notActive, // TEMP
    } = this.props;

    return (
      <div
        key={planKey}
        className={`paymentPlan ${isSelected ? "isSelected" : ""}`}
      >
        <span
          className={`planLabel ${isSelected ? "isSelected" : ""}`}
        >{`${label} PLAN`}</span>
        <span className="planPrice">{`$${price}/month`}</span>
        <Button
          className={isSelected ? "selectPlanPrimary" : "selectPlan"}
          isPrimary={isSelected}
          onClick={onClick}
        >
          {isSelected && planKey !== "free_tier" && !notActive
            ? "Unsubscribe"
            : planKey === "free_tier"
            ? "Try it"
            : "Get Started"}
        </Button>
        <div className={`planFeatures ${isSelected ? "isSelected" : ""}`}>
          {this.renderFeatures()}
        </div>
      </div>
    );
  }
}
