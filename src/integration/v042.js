// The surfaces flow-sdk 0.4.2 added, which need Flow 46.0: tabs in Flow's tab
// bars, a page group of the app's own and a page in one of Flow's menu groups,
// and a dashboard widget on the Manage and domain dashboards.
//
// ⚠️ INLINE LITERALS at every call site (zone, formType, parentPath, path,
// zones). The platform's bundle analyser reads an app's declared surface from
// string literals in the submitted source and cannot follow the manifest, so
// these are spelled out here and checked against zones.manifest.json, which
// stays the suite's source. Say loudly if the two drift.
//
// ⚠️ NO JSX — see App.js.
import React from 'react';
import log from 'loglevel';

import { entry, manifest, marker } from './zones.js';

const h = React.createElement;

const BOX = {
  padding: 12,
  margin: '8px 0',
  border: '1px dashed currentColor',
  borderRadius: 4,
  font: 'inherit',
  fontSize: 12,
};

/**
 * A rail or console tab: the call the user is dealing with, as the host hands
 * it (`context.pageContext.call`, CallTabContext), or 'none'. The value is on
 * `data-call` too, so the suite can assert it without parsing text.
 */
function callTab(id) {
  function CallTab(props) {
    const ctx = props.context || {};
    const call = ctx.pageContext && ctx.pageContext.call;
    const who = call
      ? (call.callerInfo && (call.callerInfo.name || call.callerInfo.phone)) || 'unknown'
      : 'none';
    return h(
      'div',
      Object.assign({ style: BOX, 'data-call': who }, marker(id)),
      'Test App tab (' + props.zone + ') — call: ',
      h('code', null, who),
    );
  }
  CallTab.displayName = 'TestApp(' + id + ')';
  return CallTab;
}

/**
 * The Edit site tab. It joins the panel's own Save through registerFormHooks:
 * with the box ticked, onValidate refuses the save with the manifest's
 * `refusal` (the panel shows it) and isDirty makes leaving ask to discard;
 * onSave, after Flow has saved the site, only logs.
 */
function siteTab(id) {
  const e = entry(id);
  function SiteTab(props) {
    const ctx = props.context || {};
    const page = ctx.pageContext || {};
    const [refuse, setRefuse] = React.useState(false);
    const latest = React.useRef(refuse);
    latest.current = refuse;
    const register = page.registerFormHooks;

    React.useEffect(
      function () {
        if (!register) return undefined;
        return register({
          onValidate: function () {
            return latest.current ? e.refusal : undefined;
          },
          onSave: function (saved) {
            log.info('[' + manifest.appId + '] site tab onSave', { entityId: saved.entityId });
          },
          isDirty: function () {
            return latest.current;
          },
        });
      },
      [register],
    );

    return h(
      'div',
      Object.assign(
        {
          style: BOX,
          'data-form-type': String(page.formType),
          'data-mode': String(page.mode),
          'data-entity': String(page.entityId),
          'data-hooks': register ? 'registered' : 'none',
        },
        marker(id),
      ),
      h('p', null, 'Test App tab in ' + page.formType + ' (' + page.mode + ')'),
      h(
        'label',
        { style: { display: 'inline-flex', alignItems: 'center', gap: 6 } },
        h('input', {
          type: 'checkbox',
          checked: refuse,
          disabled: !register,
          'data-testid': e.refuseTestId,
          onChange: function (ev) {
            setRefuse(ev.target.checked);
          },
        }),
        'Refuse the next save',
      ),
    );
  }
  SiteTab.displayName = 'TestApp(' + id + ')';
  return SiteTab;
}

/** The dashboard widget: whether it got the app's API client (context.api). */
function dashboardWidget(id) {
  const e = entry(id);
  function Widget(props) {
    const ctx = props.context || {};
    const api = ctx.api ? 'present' : 'absent';
    return h(
      'div',
      { style: BOX, 'data-testid': e.testId },
      'Test App widget — context.api: ',
      h('code', { 'data-testid': e.apiTestId, 'data-api': api }, api),
    );
  }
  Widget.displayName = 'TestApp(' + id + ')';
  return Widget;
}

const id = function (local) {
  return manifest.appId + '.' + local;
};

const RAIL_TAB = callTab('testapp-rail-tab');
const CONSOLE_TAB = callTab('testapp-console-tab');
const SITE_TAB = siteTab('testapp-site-tab');
const WIDGET = dashboardWidget('testapp-dashboard-widget');

/** The manifest's literals, so a drift from the call sites below is logged. */
function checkDrift() {
  const expect = {
    'testapp-rail-tab': { zone: 'comm-rail-tabs' },
    'testapp-console-tab': { zone: 'attendant-console-tabs' },
    'testapp-site-tab': { zone: 'form-tabs', formType: 'site' },
    'testapp-group': { parentPath: '/apps', path: 'sdk-testapp-group' },
    'testapp-group-page': { parentPath: '/apps/sdk-testapp-group', path: 'nested' },
    'testapp-native-group-page': { parentPath: '/manage/:domain/call-center', path: 'sdk-testapp' },
  };
  Object.keys(expect).forEach(function (id) {
    const e = entry(id);
    Object.keys(expect[id]).forEach(function (key) {
      if (e[key] !== expect[id][key]) {
        log.warn('[' + manifest.appId + '] ' + id + '.' + key + ' has drifted from zones.manifest.json');
      }
    });
  });
}

/**
 * Register the 0.4.2 surfaces. `pageFor(route)` is App.js's page factory, so
 * the nested pages are the same TestPage as every other route, with their own
 * marker. `isCancelled()` stops it between awaits once App.js has cleaned up.
 */
export async function registerV042(sdk, pageFor, isCancelled) {
  checkDrift();
  const page = function (local) {
    const e = entry(local);
    return pageFor({ id: id(local), parentPath: e.parentPath, path: e.path, testId: e.testId });
  };

  // Tabs. The rail is on every page, so its tab takes no routes.
  sdk.registerTab({
    zone: 'comm-rail-tabs',
    id: 'testapp-rail-tab',
    label: 'Test App',
    icon: 'mdi:test-tube',
    placement: { after: 'meet' },
    component: RAIL_TAB,
  });
  sdk.registerTab({
    zone: 'attendant-console-tabs',
    id: 'testapp-console-tab',
    label: 'Test App',
    icon: 'mdi:test-tube',
    component: CONSOLE_TAB,
  });
  sdk.registerTab({
    zone: 'form-tabs',
    formType: 'site',
    id: 'testapp-site-tab',
    label: 'Test App',
    placement: { after: 'basic' },
    component: SITE_TAB,
  });

  // A group of the app's own, then a page in it.
  if (isCancelled()) return;
  await sdk.registerRoute({
    id: id('testapp-group'),
    parentPath: '/apps',
    path: 'sdk-testapp-group',
    label: 'SDK Test App group',
    icon: 'mdi:test-tube',
    group: true,
  });
  if (isCancelled()) return;
  await sdk.registerRoute({
    id: id('testapp-group-page'),
    parentPath: '/apps/sdk-testapp-group',
    path: 'nested',
    label: 'Nested page',
    component: page('testapp-group-page'),
  });
  // A page inside one of Flow's own menu groups: a domain's Call center.
  if (isCancelled()) return;
  await sdk.registerRoute({
    id: id('testapp-native-group-page'),
    parentPath: '/manage/:domain/call-center',
    path: 'sdk-testapp',
    label: 'SDK Test App',
    component: page('testapp-native-group-page'),
  });

  // Eligible on both Manage dashboards; Customize places it.
  if (isCancelled()) return;
  sdk.registerWidget({
    id: 'testapp-dashboard-widget',
    zones: ['manage-dashboard-widgets', 'manage-domain-dashboard-widgets'],
    kind: 'panel',
    title: 'SDK Test App',
    description: 'Shows whether the widget got the app API client',
    icon: 'mdi:test-tube',
    category: 'other',
    size: { default: 'half', height: 2 },
    component: WIDGET,
  });

  log.info('[' + manifest.appId + '] registered 3 tabs, a page group, 2 nested pages and 1 widget (0.4.2)');
}

/** Withdraw everything registerV042 registers, for App.js's cleanup. */
export function unregisterV042(sdk) {
  sdk.unregisterTab('testapp-rail-tab');
  sdk.unregisterTab('testapp-console-tab');
  sdk.unregisterTab('testapp-site-tab');
  sdk.unregisterRoute(id('testapp-native-group-page'));
  sdk.unregisterRoute(id('testapp-group-page'));
  sdk.unregisterRoute(id('testapp-group'));
  sdk.unregisterWidget('testapp-dashboard-widget');
}
