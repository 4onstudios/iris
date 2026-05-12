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
    // eslint-disable-next-line no-unused-vars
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

    return (
      <>
        <div id="landing">
          <Header isTransparent />

          <div id="overTheFold">
            <div id="landingHeading">
              <span id="landingTitle">
                AI-native coding, <span>privacy first</span>
              </span>
              <p id="landingSubtitle">
                Airis is the intelligent secure editor built for professional
                teams: agent workflows, local-first controls, and enterprise
                trust in one workspace.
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
                  <span>Ship faster with AI-native workflows</span>
                  <p>
                    Debug, refactor, and orchestrate coding tasks from one
                    interface designed to feel like premium developer tooling.
                  </p>
                </div>
              </div>
              <div id="chatbotFeature">
                <div className="featureOverview">
                  <span>Keep security and control by default</span>
                  <p>
                    Bring your own model keys, keep credentials under your
                    policy, and collaborate with Airis Chat without giving up
                    ownership of your environment.
                  </p>
                </div>
                <img src="./images/chatbot_demo.jpg" alt="Chatbot workflow demo" />
              </div>
            </div>
            <div id="pricingSection">
              <div id="subscriptionHeading">
                <span id="subscriptionParent">PRICING</span>
                <span id="subscriptionTitle">Scale with confidence</span>
                <p id="subscriptionSubtitle">
                  Start with lightweight access and move to higher-capability
                  plans as your team adopts Airis across projects.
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
