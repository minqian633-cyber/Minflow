"use client";

import { AlertCircle, RotateCcw } from "lucide-react";
import { Component, type ErrorInfo, type ReactNode } from "react";

type AgentErrorBoundaryProps = {
  children: ReactNode;
  label?: string;
};

type AgentErrorBoundaryState = {
  hasError: boolean;
};

export default class AgentErrorBoundary extends Component<AgentErrorBoundaryProps, AgentErrorBoundaryState> {
  state: AgentErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): AgentErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    if (process.env.NODE_ENV !== "production") {
      console.error("[workflow-agent] section render failed", {
        label: this.props.label,
        message: error.message,
        componentStack: errorInfo.componentStack,
      });
    }
  }

  retry = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <div className="mx-4 mt-3 rounded-2xl border border-amber-300/18 bg-amber-500/10 px-4 py-3 text-sm text-amber-100">
        <div className="flex items-start gap-2">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="font-medium">{this.props.label ?? "Agent 区块"}暂时无法显示</div>
            <div className="mt-1 text-xs leading-5 text-amber-100/80">画布本身不受影响，可以重试渲染这个区块。</div>
            <button
              type="button"
              onClick={this.retry}
              className="mt-3 inline-flex items-center gap-1 rounded-full border border-amber-100/20 px-3 py-1.5 text-xs text-amber-50 hover:bg-amber-100/10"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              重试渲染
            </button>
          </div>
        </div>
      </div>
    );
  }
}
