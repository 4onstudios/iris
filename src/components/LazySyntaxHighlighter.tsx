import React, { useEffect, useState } from "react";

type LoadedHighlighter = {
  SyntaxHighlighter: React.ComponentType<any>;
  style: Record<string, unknown>;
};

type LazySyntaxHighlighterProps = {
  children: React.ReactNode;
  language?: string;
  className?: string;
  PreTag?: React.ElementType;
  showLineNumbers?: boolean;
  startingLineNumber?: number;
  customStyle?: React.CSSProperties;
  [key: string]: any;
};

let highlighterPromise: Promise<LoadedHighlighter> | null = null;

const loadHighlighter = async (): Promise<LoadedHighlighter> => {
  if (!highlighterPromise) {
    highlighterPromise = Promise.all([
      import("react-syntax-highlighter"),
      import("react-syntax-highlighter/dist/esm/styles/prism"),
    ]).then(([highlighterModule, styleModule]) => ({
      SyntaxHighlighter: highlighterModule.Prism,
      style: styleModule.dracula,
    }));
  }

  return highlighterPromise;
};

const LazySyntaxHighlighter = ({
  children,
  className,
  customStyle,
  ...props
}: LazySyntaxHighlighterProps) => {
  const [loadedHighlighter, setLoadedHighlighter] =
    useState<LoadedHighlighter | null>(null);

  useEffect(() => {
    let isMounted = true;

    loadHighlighter().then((module) => {
      if (isMounted) {
        setLoadedHighlighter(module);
      }
    });

    return () => {
      isMounted = false;
    };
  }, []);

  if (!loadedHighlighter) {
    return (
      <pre className={className} style={customStyle}>
        <code>{children}</code>
      </pre>
    );
  }

  const { SyntaxHighlighter, style } = loadedHighlighter;

  return (
    <SyntaxHighlighter
      style={style}
      className={className}
      customStyle={customStyle}
      {...props}
    >
      {children}
    </SyntaxHighlighter>
  );
};

export default LazySyntaxHighlighter;