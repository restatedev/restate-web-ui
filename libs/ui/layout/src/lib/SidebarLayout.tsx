import { type PropsWithChildren } from 'react';
import { ZONE_IDS, LayoutZone } from './LayoutZone';
import { SidebarComplementaryOutlet } from './SidebarComplementaryOutlet';
import {
  NOTIFICATION_ZONE_ID,
  NotificationRegion,
} from '@restate/ui-notification';
import { Toolbar } from './Toolbar';
import { Sidebar, SidebarProvider, useSidebar } from './Sidebar';

export function SidebarLayout({ children }: PropsWithChildren) {
  return (
    <SidebarProvider>
      <SidebarShell>{children}</SidebarShell>
    </SidebarProvider>
  );
}

function SidebarShell({ children }: PropsWithChildren) {
  const { isDrawer, isCollapsed } = useSidebar();
  return (
    <div
      data-shell=""
      className="relative flex min-h-screen w-full overflow-x-clip [--cp-toolbar-top:0.75rem] [--cp-toolbar-tuck:0.75rem]"
    >
      <Sidebar />
      <div
        inert={isDrawer && isCollapsed === false}
        className="mx-auto flex min-h-screen min-w-0 flex-col border-l border-surface/80 py-3 has-[~aside>#layout-complementary>*]:border-r max-md:w-screen max-md:shrink-0 sm:py-6 md:w-full md:flex-1 [&:has(#layout-content_[data-content-panel-fill-viewport])]:py-0 [&:has(#layout-content_[data-detail-header])]:pt-0 max-md:[&:has(#layout-content_[data-list-page-header])]:pt-0 max-md:[.peer:not(:has([data-variant=hidden]))~&]:pt-10 max-md:[.peer:not(:has([data-variant=hidden]))~&]:[--sidebar-toggle-gap:2.75rem]"
      >
        <div
          id={NOTIFICATION_ZONE_ID}
          className="sticky top-3 z-110 mx-auto h-0 w-full max-w-4xl"
        />
        <NotificationRegion />
        <main
          id={ZONE_IDS[LayoutZone.Content]}
          className="relative flex max-w-full min-w-0 flex-auto flex-col py-4 max-md:has-[[data-list-page-header]]:pt-0 [&:has([data-content-panel-fill-viewport])]:min-h-0 [&:has([data-content-panel-fill-viewport])]:flex-1 [&:has([data-content-panel-fill-viewport])]:py-0 [&:has([data-detail-header])]:pt-0 [&>*:has([data-content-panel-fill-viewport])]:flex-1 [&>[data-content-panel-fill-viewport]]:flex-1"
        />
        {children}
        <Toolbar id={ZONE_IDS[LayoutZone.Toolbar]} />
      </div>
      <SidebarComplementaryOutlet id={ZONE_IDS[LayoutZone.Complementary]} />
    </div>
  );
}
