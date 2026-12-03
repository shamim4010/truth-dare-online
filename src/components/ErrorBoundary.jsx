"use client";

import { Component } from "react";

/** Catches render errors so one broken widget never blanks the whole app. */
export default class ErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    if (process.env.NODE_ENV !== "production") console.error(error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    if (this.props.fallback !== undefined) return this.props.fallback;
    return (
      <div className="card mx-auto mt-16 max-w-md p-8 text-center">
        <h1 className="text-xl font-extrabold">Something went wrong</h1>
        <p className="mt-2 text-sm text-muted">The page hit an error. Reload to get back to the table.</p>
        <button className="btn-primary mt-6" onClick={() => window.location.reload()}>Reload page</button>
      </div>
    );
  }
}
