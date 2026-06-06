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
    const { features } = this.props;

    return features.map((feature, index) => (
      <div key={index} className="planFeature">
        <span className="planFeatureCheck">✓</span>
        <span>{feature}</span>
      </div>
    ));
  }

  render() {
    const { label, price, isSelected, onClick, planKey, notActive } = this.props;

    const buttonLabel =
      isSelected && planKey !== "free_tier" && !notActive
        ? "Unsubscribe"
        : planKey === "free_tier"
          ? "Get started"
          : "Start free trial";

    return (
      <div className={`paymentPlan${isSelected ? " isSelected" : ""}`}>
        {isSelected && (
          <div className="planBadge">MOST POPULAR</div>
        )}

        <span className="planLabel">{label}</span>

        <div className="planPriceRow">
          <span className="planPrice">${price}</span>
          <span className="planPricePer">/mo</span>
        </div>

        <p className="planDesc">
          {planKey === "free_tier" && "For solo developers exploring AIRIS."}
          {planKey === "unlimited" && "For developers who ship daily."}
          {planKey === "power" && "For teams who need it all."}
        </p>

        <div className="planDivider" />

        <div className={`planFeatures${isSelected ? " isSelected" : ""}`}>
          {this.renderFeatures()}
        </div>

        <Button
          className={isSelected ? "selectPlanPrimary" : "selectPlan"}
          isPrimary={isSelected}
          onClick={onClick}
        >
          {buttonLabel}
        </Button>
      </div>
    );
  }
}