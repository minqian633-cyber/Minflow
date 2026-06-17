// Shared canvas components use this narrow navigation contract so they can run
// under Next.js today and a static Tauri shell later.
export type WorkflowNavigation = {
  push: (href: string) => void;
  back: () => void;
};

export function pushWorkflowRoute(navigation: Pick<WorkflowNavigation, "push"> | undefined, href: string) {
  if (navigation) {
    navigation.push(href);
    return;
  }

  if (typeof window !== "undefined") {
    window.location.assign(href);
  }
}

export function backWorkflowRoute(navigation: Pick<WorkflowNavigation, "back"> | undefined) {
  if (navigation) {
    navigation.back();
    return;
  }

  if (typeof window !== "undefined") {
    if (window.history.length > 1) {
      window.history.back();
      return;
    }

    window.location.assign("/canvas/projects");
  }
}
