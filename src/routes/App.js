import React, { useState } from "react";

import withAuth from "../auth/withAuth";

import Header from "../containers/Header";
import CodeEditor from "../containers/CodeEditor";
import ChatBot from "../containers/ChatBot";
import ThemeToggle from "../components/ThemeToggle";

import {
  OLD_CODE_LABEL,
  NEW_CODE_LABEL,
  DEFAULT_LANGUAGE,
} from "../library/constants";
import { withRouter, updateDiffIndexing, diffCode } from "../library/utilities";

import { codeEditOpenAI } from "../api/chatgpt";

import "../styles/App.css";
import Sidebar from "../containers/SideBar";

const App = (props) => {
  const [state, setState] = useState({
    language: DEFAULT_LANGUAGE,
    code: ["# Paste your code here"],
    errorMessage: "",
    diffs: [],
    waitingForDebug: false,
    waitingForSuggestedChanges: false,
    suggestedMessages: [],
    waitingForDiffResolution: false,
    shouldUpdateContext: true,
    isRateLimited: false,
  });

  // All utility and event handler functions can be defined here
  // with necessary changes to access and update state variables

  /* Utilities */

  const onSelectLanguage = (language) => {
    setState((prevState) => ({ ...prevState, language: language }));
  };

  const onResolveAllDiffs = (accept = true) => {
    const { diffs, code } = state;

    let linesToDelete = [];
    diffs.forEach((diff) => {
      const { oldLines, newLines, mergeLine } = diff;

      let indicatorLineNum;
      if (accept) {
        linesToDelete.push(...oldLines);
        indicatorLineNum = newLines.at(-1);
      } else {
        linesToDelete.push(...newLines);
        indicatorLineNum = oldLines.at(0);
      }

      linesToDelete.push(mergeLine);

      if (indicatorLineNum !== undefined) {
        let line = code[indicatorLineNum];

        if (line === OLD_CODE_LABEL || line === NEW_CODE_LABEL) {
          linesToDelete.push(indicatorLineNum);
        }
      }
    });

    let updatedCode = code.filter((_, index) => !linesToDelete.includes(index));
    setState((prevState) => ({
      ...prevState,
      code: updatedCode,
      diffs: [],
    }));
  };

  const onResolveDiff = (diff, linesToDelete, indicatorLineNum) => {
    const { code, diffs } = state;
    const { id: diffId, oldCodeWidget, newCodeWidget } = diff;

    if (indicatorLineNum !== undefined) {
      let line = code[indicatorLineNum];

      if (line === OLD_CODE_LABEL || line === NEW_CODE_LABEL) {
        linesToDelete.push(indicatorLineNum);
      }
    }

    // Delete widgets from editor
    oldCodeWidget.clear();
    newCodeWidget.clear();

    let numLinesDeleted = linesToDelete.length;
    let updatedDiffs = diffs
      .map((otherDiff, index) => {
        const { id: otherDiffId, oldLines, newLines, mergeLine } = otherDiff;

        // If diff comes before one that was resolved, no line update needed
        if (otherDiffId <= diffId) {
          return otherDiff;
        }

        // Updates line numbers in codeChange objects after lines are deleted
        otherDiff.oldLines = oldLines.map((line) => line - numLinesDeleted);
        otherDiff.newLines = newLines.map((line) => line - numLinesDeleted);
        otherDiff.mergeLine = mergeLine - numLinesDeleted;

        return otherDiff;
      })
      .filter((otherDiff) => otherDiff.id != diffId);
    let updatedCode = code.filter((_, index) => !linesToDelete.includes(index));

    setState((prevState) => ({
      ...prevState,
      code: updatedCode,
      diffs: updatedDiffs,
    }));
  };

  const onSuggestChanges = async (message) => {
    const { isAuthenticated, loginWithRedirect, getAccessTokenSilently, user } =
      props.auth;
    const { code, diffs } = state;

    if (diffs.length != 0) {
      setState((prevState) => ({
        ...prevState,
        waitingForDiffResolution: true,
      }));
      return;
    }

    if (!isAuthenticated) {
      loginWithRedirect({
        appState: {
          returnTo: window.location.pathname,
        },
      });
      return;
    } else {
      setState((prevState) => ({
        ...prevState,
        waitingForDiffResolution: true,
      }));
    }

    const response = await codeEditOpenAI(code.join("\n"), message);

    if (response.status === "success") {
      const new_code = response.data.message;
      let newCode = new_code.split("\n");
      let { mergedCode, diffs } = diffCode(code, newCode);
      setState((prevState) => ({
        ...prevState,
        waitingForSuggestedChanges: false,
        code: mergedCode,
        diffs,
      }));
    } else {
      setState((prevState) => ({
        ...prevState,
        waitingForSuggestedChanges: false,
      }));
    }
  };

  const onCodeChange = (editor, data, newCode) => {
    const { code, diffs } = state;
    newCode = newCode.split("\n");

    // Lines were either inserted or deleted, requiring an update in diff indexing
    if (code.length !== newCode.length) {
      updateDiffIndexing(diffs, data);
    }

    // TODO: Find a more intelligent way to determine whether we should update context (e.g. threshold for % of code changed?)
    setState((prevState) => ({
      ...prevState,
      code: newCode,
      diffs,
      shouldUpdateContext: true,
    }));
  };

  const setCachedDocumentIds = (documentIds) => {
    if (documentIds.length !== 0) {
      localStorage.setItem("cachedDocumentIds", JSON.stringify(documentIds));
    }

    setState((prevState) => ({ ...prevState, shouldUpdateContext: false }));
  };

  const {
    language,
    code,
    diffs,
    waitingForDiffResolution,
    waitingForSuggestedChanges,
    suggestedMessages,
    errorMessage,
    shouldUpdateContext,
    isRateLimited,
  } = state;

  const [isChatBotVisible, setIsChatBotVisible] = useState(true);

  return (
    <>
      <ThemeToggle />
      <div className="app">
        <Header onClick={() => setIsChatBotVisible(!isChatBotVisible)} />

        <div className="body">
          <Sidebar />

          <CodeEditor
            code={code}
            diffs={diffs}
            onResolveDiff={onResolveDiff}
            onResolveAllDiffs={onResolveAllDiffs}
            onChange={onCodeChange}
            language={language}
            onSelectLanguage={onSelectLanguage}
            isRateLimited={isRateLimited}
            waitingForDiffResolution={waitingForDiffResolution}
            onSuggestChanges={onSuggestChanges}
            onCloseDiffAlert={() =>
              setState((prevState) => ({
                ...prevState,
                waitingForDiffResolution: false,
              }))
            }
          />

          {/* Conditionally render ChatBot */}
          {isChatBotVisible && (
            <ChatBot
              suggestedMessages={suggestedMessages}
              clearSuggestedMessages={() =>
                setState((prevState) => ({
                  ...prevState,
                  suggestedMessages: [],
                }))
              }
              errorMessage={errorMessage}
              code={code.join("\n")}
              shouldUpdateContext={shouldUpdateContext}
              setCachedDocumentIds={setCachedDocumentIds}
              onSuggestChanges={onSuggestChanges}
              waitingForSuggestedChanges={waitingForSuggestedChanges}
              language={language}
              isExpanded={isChatBotVisible}
            />
          )}
        </div>
      </div>
    </>
  );
};

export default withRouter(withAuth(App));
