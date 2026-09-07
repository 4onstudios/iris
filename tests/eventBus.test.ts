import EventBus from "../src/library/eventBus";

describe("EventBus command delivery", () => {
  it("does not replay workspace commands after a late subscription", () => {
    const bus = new EventBus();
    const listener = jest.fn();

    bus.emit("ui:workspace:refresh");
    bus.subscribe("ui:workspace:refresh", listener);

    expect(listener).not.toHaveBeenCalled();
  });

  it("continues buffering state events for late subscribers", () => {
    const bus = new EventBus();
    const listener = jest.fn();

    bus.emit("ui:theme:change", { theme: "dark" });
    bus.subscribe("ui:theme:change", listener);

    expect(listener).toHaveBeenCalledWith({ theme: "dark" });
  });
});
