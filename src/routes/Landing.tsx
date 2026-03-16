import React, { Component } from "react";

import Button from "../components/Button";
import Header from "../containers/Header";
import PaymentPlan from "../containers/PaymentPlan";

import { withRouter } from "../library/utilities";
import Mixpanel from "../library/mixpanel";

import "../styles/Landing.css";

type LandingAuthUser = {
  sub?: string;
  email?: string;
};

type LandingProps = {
  auth: {
    isAuthenticated: boolean;
    user: LandingAuthUser;
  };
  router: {
    navigate: (path: string) => void;
  };
};

class Landing extends Component<LandingProps> {
  constructor(props: LandingProps) {
    super(props);

    this.onGetStarted = this.onGetStarted.bind(this);
  }

  onGetStarted() {
    const { navigate } = this.props.router;
    navigate("/playground");
  }

  componentDidMount() {
    const { user, isAuthenticated } = this.props.auth;

    if (isAuthenticated) {
      Mixpanel.identify(user.sub);
      Mixpanel.people.set({ email: user.email });
    }
  }

  render() {
    const { navigate } = this.props.router;
    const { isAuthenticated } = this.props.auth;

    return (
      <>
        <div id="landing">
          <Header isTransparent />

          <div id="overTheFold">
            <div id="landingHeading">
              <span id="landingTitle">
                Fix your broken code <span>in seconds</span>
              </span>
              <p id="landingSubtitle">
                Stop pasting error messages into Google. Use AI to debug your
                code and teach you along the way.
              </p>
            </div>
            <Button id="getStartedButton" isPrimary onClick={this.onGetStarted}>
              Get started
            </Button>
          </div>

          <div id="underTheFold">
            <div id="featuresSection">
              <div id="debugFeature">
                <img src="./images/debug_demo.jpg" alt="Debug workflow demo" />
                <div className="featureOverview">
                  <span>Fix your code with one click</span>
                  <p>
                    Input your code and describe the problem, and Airis will
                    propose a fix with just one click.
                  </p>
                </div>
              </div>
              <div id="chatbotFeature">
                <div className="featureOverview">
                  <span>Talk to AI about your code</span>
                  <p>
                    For more advanced errors, diagnose them by discussing your
                    code with the Airis chatbot.
                  </p>
                </div>
                <img src="./images/chatbot_demo.jpg" alt="Chatbot workflow demo" />
              </div>
            </div>
            <div id="pricingSection">
              <div id="subscriptionHeading">
                <span id="subscriptionParent">PRICING</span>
                <span id="subscriptionTitle">Build more, debug less</span>
                <p id="subscriptionSubtitle">
                  Cut StackOverflow out of the loop. Stop wasting time adding
                  print statements to your code.
                </p>
              </div>
              <div id="pricingOptions">
                <PaymentPlan
                  key={0}
                  label="FREE"
                  price={0}
                  planKey="free_tier"
                  features={[
                    "50 code fixes",
                    "50 code scans",
                    "50 chatbot messages",
                  ]}
                  onClick={() => {
                    navigate("/playground");
                  }}
                />
                <PaymentPlan
                  isSelected
                  key={1}
                  label="UNLIMITED"
                  price={5}
                  planKey="unlimited"
                  features={[
                    "Unlimited code fixes",
                    "Unlimited code fixes",
                    "Unlimited chatbot messages",
                  ]}
                  notActive
                  onClick={() => {
                    navigate("/subscription");
                  }}
                />
                <PaymentPlan
                  key={2}
                  label="POWER"
                  price={15}
                  planKey="power"
                  features={[
                    "Unlimited everything",
                    "Import from Github",
                    "Run your code on-site",
                  ]}
                  onClick={() => {
                    navigate("/subscription");
                  }}
                />
              </div>
            </div>
          </div>
        </div>
      </>
    );
  }
}

export default withRouter(Landing);
