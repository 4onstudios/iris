declare module "*.mdx" {
    import type { ComponentType, ComponentPropsWithoutRef } from "react";

    const MDXComponent: ComponentType<ComponentPropsWithoutRef<"div">>;
    export default MDXComponent;
}
