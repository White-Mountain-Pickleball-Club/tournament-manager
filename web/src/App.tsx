import { Navigate, Route, Routes, useLocation, useParams } from "react-router-dom";
import LoginPage from "./auth/LoginPage";
import { RequireAuth } from "./auth/RequireAuth";
import { RequireProfile } from "./auth/RequireProfile";
import { RequirePlatformAdmin } from "./auth/RequirePlatformAdmin";
import { ProfileOnboarding } from "./auth/ProfileOnboarding";
import { PartnerInviteOnboarding } from "./auth/PartnerInviteOnboarding";
import EnvBanner from "./components/EnvBanner";
import FeedbackWidget from "./components/FeedbackWidget";
import ScrollToTop from "./components/ScrollToTop";
import CampaignCapture from "./components/CampaignCapture";
import { RouteTracker, ConsentBanner } from "./components/AnalyticsConsent";
import PartnerInvitesBanner from "./components/PartnerInvitesBanner";
import { PartnerInvitesProvider } from "./components/PartnerInvitesContext";
import PendingPaymentsBar from "./components/PendingPaymentsBar";
import { PendingPaymentsProvider } from "./components/PendingPaymentsContext";
import SiteHeader from "./components/SiteHeader";
import OrgNavProvider from "./components/OrgNavProvider";
import AdminIndexPage from "./pages/admin/AdminIndexPage";
import AdminLayout from "./pages/admin/AdminLayout";
import { OwnersAndAdmins } from "./components/OwnersAndAdmins";
import AttendeesPage from "./pages/admin/AttendeesPage";
import SiteAttendeesPage from "./pages/admin/SiteAttendeesPage";
import SiteAdminPage from "./pages/admin/SiteAdminPage";
import SiteUnregisteredPage from "./pages/admin/SiteUnregisteredPage";
import PlayerDetailPage from "./pages/admin/PlayerDetailPage";
import MergeAccountsPage from "./pages/admin/MergeAccountsPage";
import ChangeRequestsPage from "./pages/admin/ChangeRequestsPage";
import BulkEventsEditPage from "./pages/admin/BulkEventsEditPage";
import CourtManagerPage from "./pages/admin/CourtManagerPage";
import CreateOrganizationPage from "./pages/admin/CreateOrganizationPage";
import PlatformSettingsPage from "./pages/admin/PlatformSettingsPage";
import QuotesListPage from "./pages/admin/quotes/QuotesListPage";
import QuoteEditorPage from "./pages/admin/quotes/QuoteEditorPage";
import CatalogAdminPage from "./pages/admin/quotes/CatalogAdminPage";
import ContractPage from "./pages/admin/quotes/ContractPage";
import OrgStripeSettingsPage from "./pages/admin/OrgStripeSettingsPage";
import OrgUsersPage from "./pages/admin/OrgUsersPage";
import OrgContactsPage from "./pages/admin/OrgContactsPage";
import EmailPage from "./pages/admin/EmailPage";
import OrgDangerZonePage from "./pages/admin/OrgDangerZonePage";
import StripeOauthCallbackPage from "./pages/admin/StripeOauthCallbackPage";
import TournamentFormPage from "./pages/admin/TournamentFormPage";
import TournamentWizardPage from "./pages/admin/TournamentWizardPage";
import EventConsolePage from "./pages/admin/EventConsolePage";
import EventFormPage from "./pages/admin/EventFormPage";
import ScorecardsPage from "./pages/admin/ScorecardsPage";
import PoolSheetsPage from "./pages/admin/PoolSheetsPage";
import TournamentCourtManagerPage from "./pages/admin/TournamentCourtManagerPage";
import CheckoutPage from "./pages/public/CheckoutPage";
import DonatePage from "./pages/public/DonatePage";
import CustomerQuotePage from "./pages/public/CustomerQuotePage";
import EstimatePage from "./pages/public/EstimatePage";
import GettingStartedPage from "./pages/public/GettingStartedPage";
import OrganizersPage from "./pages/public/OrganizersPage";
import HomePage from "./pages/public/HomePage";
import {
  CustomDomainProvider,
  useCustomDomain,
} from "./lib/customDomain";
import PrivacyPage from "./pages/public/PrivacyPage";
import TermsPage from "./pages/public/TermsPage";
import PartnerAcceptPage from "./pages/public/PartnerAcceptPage";
import ProfilePage from "./pages/public/ProfilePage";
import PublicTournamentPage from "./pages/public/PublicTournamentPage";
import TournamentContactPage from "./pages/public/TournamentContactPage";
import StartTimesPage from "./pages/public/StartTimesPage";
import LiveResultsPage from "./pages/public/LiveResultsPage";
import TvStandingsPage from "./pages/public/TvStandingsPage";
import { isTvPath } from "./lib/tvBoard";
import TournamentRecapPage from "./pages/public/TournamentRecapPage";
import CreditLandingPage from "./pages/public/CreditLandingPage";
import ShareLinkRedirectPage from "./pages/public/ShareLinkRedirectPage";
import ShareLinksPage from "./pages/admin/ShareLinksPage";
import MyTournamentsPage from "./pages/public/MyTournamentsPage";
import PartnerInvitesPage from "./pages/public/PartnerInvitesPage";
import RegisterPage from "./pages/public/RegisterPage";
import ResetPasswordPage from "./pages/public/ResetPasswordPage";
import TournamentSetupIntakePage from "./pages/public/TournamentSetupIntakePage";
import AuthConfirmPage from "./pages/public/AuthConfirmPage";
import SchedulePage from "./pages/admin/SchedulePage";
import CheckInPage from "./pages/admin/CheckInPage";
import TournamentBriefingPage from "./pages/admin/TournamentBriefingPage";
import RegistrationStatusPage from "./pages/admin/RegistrationStatusPage";
import TournamentSummaryPage from "./pages/admin/TournamentSummaryPage";
import TournamentWaitlistPage from "./pages/admin/TournamentWaitlistPage";
import MergeEventsPage from "./pages/admin/MergeEventsPage";
import OfflineFieldPage from "./pages/admin/tools/OfflineFieldPage";
import SeedEventPage from "./pages/admin/tools/SeedEventPage";
import SeedScenariosPage from "./pages/admin/tools/SeedScenariosPage";
import TestPlayersPage from "./pages/admin/tools/TestPlayersPage";
import TournamentContactsPage from "./pages/admin/TournamentContactsPage";
import TournamentCouponsPage from "./pages/admin/TournamentCouponsPage";
import TournamentDonationsPage from "./pages/admin/TournamentDonationsPage";
import LocationsPage from "./pages/admin/LocationsPage";
import TournamentLayout from "./components/TournamentLayout";
import TournamentDetailPage from "./pages/admin/TournamentDetailPage";
import TournamentsListPage from "./pages/admin/TournamentsListPage";
import PairingBoardPage from "./pages/admin/PairingBoardPage";
import PbImportPage from "./pages/admin/PbImportPage";
import { LateResults } from "./components/LateResults";

// The site root. On a canonical host this is the marketing HomePage. On a
// mapped custom domain (#408) it renders that domain's tournament at the
// clean root (pickleballangels.com → the Seacoast tournament).
function RootRoute() {
  const cd = useCustomDomain();
  if (cd.status === "loading") {
    return (
      <div style={{ padding: "64px 20px", textAlign: "center", color: "#6b7280" }}>
        Loading…
      </div>
    );
  }
  if (cd.status === "resolved") {
    return (
      <PublicTournamentPage
        orgSlugOverride={cd.orgSlug}
        tournamentSlugOverride={cd.tournamentSlug}
      />
    );
  }
  // canonical host, or a custom host with no mapping → normal home.
  return <HomePage />;
}

// The Email-history page moved from /admin/:orgSlug/contacts/emails to the
// Email page's History tab. Preserve old links.
function EmailHistoryRedirect() {
  const { orgSlug } = useParams();
  return <Navigate to={`/admin/${orgSlug}/email?tab=history`} replace />;
}

export default function App() {
  // The TV standings board is a wall display nobody can tap, so it runs without
  // the header, banners, help button, consent prompt or login redirects. It
  // shows the test-environment strip itself.
  const tv = isTvPath(useLocation().pathname);
  return (
    <CustomDomainProvider>
    <OrgNavProvider>
    <PartnerInvitesProvider>
    <PendingPaymentsProvider>
      {/* Non-prod strip across the very top (TEST / DEV). Renders nothing on
          production. First element so it sits above the sticky header. */}
      {!tv && <EnvBanner />}
      {/* Reset scroll to the top on every route change (React Router doesn't). */}
      <ScrollToTop />
      {/* Campaign capture (D-0077): persist a `?c=<campaign>` query param
          for the session, first-party only — no third-party script, and
          independent of analytics consent (RouteTracker below is gated on
          consent; this must not be). */}
      <CampaignCapture />
      {/* Global top banner — rendered once for the whole app.
          SiteHeader hides itself on /login so the only "Sign in"
          surface there is the page itself. */}
      {!tv && <SiteHeader />}
      {/* Global partner-invite banner — appears below the header
          when the signed-in player has pending partner invites
          anywhere, regardless of the current route. */}
      {!tv && <PartnerInvitesBanner />}
      {/* Post-login nudge to finish an incomplete profile (soft; skippable). */}
      {!tv && <ProfileOnboarding />}
      {/* Post-login surfacing of pending partner invites — routes to /invites
          (after the profile nudge, which takes precedence). */}
      {!tv && <PartnerInviteOnboarding />}
      <Routes>
        <Route path="/" element={<RootRoute />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/auth/confirm" element={<AuthConfirmPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      {/* Customer tournament-setup intake — public, token-gated, no auth.
          The token scopes read/write via get_setup_by_token / save_setup_by_token. */}
      <Route path="/setup/:token" element={<TournamentSetupIntakePage />} />

      {/* Public tournament pages — anonymous-readable. RLS already
          restricts to status in (published, closed, completed). */}
      <Route
        path="/t/:orgSlug/:tournamentSlug"
        element={<PublicTournamentPage />}
      />
      {/* My Tournaments — player's personal registration history. Auth
          required (must be signed in to have registrations). */}
      <Route
        path="/my-tournaments"
        element={
          <RequireAuth>
            <MyTournamentsPage />
          </RequireAuth>
        }
      />
      {/* Pending partner invites — post-login landing (and reachable from the
          global banner). Auth required; reads the shared invites context. */}
      <Route
        path="/invites"
        element={
          <RequireAuth>
            <PartnerInvitesPage />
          </RequireAuth>
        }
      />
      {/* Profile — one-time setup that owns name / phone / gender /
          ratings. Auth required. Reached either via RequireProfile's
          forced redirect (when the user has no name on file) or
          manually via an "Edit profile" link. The ?return= param
          governs where to send them next. */}
      <Route
        path="/profile"
        element={
          <RequireAuth>
            <ProfilePage />
          </RequireAuth>
        }
      />
      {/* Registration — auth required + profile required. RequireAuth
          bounces unauthenticated visitors to /login; RequireProfile
          bounces anyone without a complete player profile to /profile.
          Both route the user back here when they're done. */}
      <Route
        path="/t/:orgSlug/:tournamentSlug/register"
        element={
          <RequireAuth>
            <RequireProfile>
              <RegisterPage />
            </RequireProfile>
          </RequireAuth>
        }
      />
      {/* Checkout for the new register-then-checkout flow. Auth +
          profile required (you need a player record to have pending
          regs). Reads pending_payment regs for this tournament,
          flips them to paid on Pay + fires partner-invite emails. */}
      <Route
        path="/t/:orgSlug/:tournamentSlug/checkout"
        element={
          <RequireAuth>
            <RequireProfile>
              <CheckoutPage />
            </RequireProfile>
          </RequireAuth>
        }
      />
      {/* Public contact page — anonymous-readable, no auth required. */}
      <Route
        path="/t/:orgSlug/:tournamentSlug/start-times"
        element={<StartTimesPage />}
      />
      {/* Public live results — anonymous-readable, no auth required. */}
      <Route
        path="/t/:orgSlug/:tournamentSlug/results"
        element={<LiveResultsPage />}
      />
      {/* TV standings board — one bracket, full screen, updates itself. With
          no bracket in the URL: the only bracket, or a list to pick from. */}
      <Route path="/t/:orgSlug/:tournamentSlug/tv/:bracket?" element={<TvStandingsPage />} />
      {/* Public recap — anonymous-readable, completed tournaments only (#1101). */}
      <Route
        path="/t/:orgSlug/:tournamentSlug/recap"
        element={<TournamentRecapPage />}
      />
      {/* $20-credit landing page the recap CTA points at (#1114). Org-scoped
          (not tournament-scoped) since the credit is good on any of the
          org's tournaments. */}
      <Route path="/s/:slug" element={<ShareLinkRedirectPage />} />
      <Route path="/t/:orgSlug/credit" element={<CreditLandingPage />} />
      <Route
        path="/t/:orgSlug/:tournamentSlug/contact"
        element={<TournamentContactPage />}
      />
      {/* Public charity donation — anonymous, no auth (#377). */}
      <Route
        path="/t/:orgSlug/:tournamentSlug/donate"
        element={<DonatePage />}
      />
      {/* Partner invite accept page. NOT wrapped in RequireAuth /
          RequireProfile — the page handles those states internally so
          unauthenticated visitors still see the "you've been invited"
          context banner before being asked to sign in. */}
      <Route
        path="/t/:orgSlug/:tournamentSlug/invites/:token"
        element={<PartnerAcceptPage />}
      />

      {/* /admin → org picker (or auto-redirect if user has only one org) */}
      <Route
        path="/admin"
        element={
          <RequireAuth>
            <AdminIndexPage />
          </RequireAuth>
        }
      />

      {/* Platform-admin-only flow to spin up a new organization. Defined
          BEFORE the :orgSlug catch-all so the router doesn't treat
          "new-org" as a slug. The page itself double-gates on
          usePlatformAdmin. */}
      <Route
        path="/admin/new-org"
        element={
          <RequireAuth>
            <CreateOrganizationPage />
          </RequireAuth>
        }
      />

      {/* Platform-admin-only settings (fee config). Defined before
          the :orgSlug catch-all so "platform" isn't treated as a slug. */}
      <Route
        path="/admin/platform"
        element={
          <RequireAuth>
            <PlatformSettingsPage />
          </RequireAuth>
        }
      />

      {/* Platform-admin-only Quote Studio. Defined before the :orgSlug
          catch-all so "quotes" isn't treated as a slug. */}
      <Route
        path="/admin/quotes"
        element={
          <RequireAuth>
            <QuotesListPage />
          </RequireAuth>
        }
      />
      <Route
        path="/admin/quotes/catalog"
        element={
          <RequireAuth>
            <CatalogAdminPage />
          </RequireAuth>
        }
      />
      <Route
        path="/admin/quotes/new"
        element={
          <RequireAuth>
            <QuoteEditorPage />
          </RequireAuth>
        }
      />
      <Route
        path="/admin/quotes/:quoteId"
        element={
          <RequireAuth>
            <QuoteEditorPage />
          </RequireAuth>
        }
      />
      <Route
        path="/admin/quotes/:quoteId/contract/:contractId"
        element={
          <RequireAuth>
            <ContractPage />
          </RequireAuth>
        }
      />

      {/* Stripe Connect OAuth callback. Fixed path (no org slug) so a
          single redirect_uri can be registered in Stripe Connect
          platform settings. The org comes through the OAuth state
          param. Also defined before the :orgSlug catch-all. */}
      <Route
        path="/admin/oauth/stripe-callback"
        element={
          <RequireAuth>
            <StripeOauthCallbackPage />
          </RequireAuth>
        }
      />

      {/* Platform-admin-only Site Admin home (dashboard of platform tools).
          Defined before the :orgSlug catch-all so "site" isn't treated as a
          slug. The page double-gates on usePlatformAdmin. */}
      <Route
        path="/admin/site"
        element={
          <RequireAuth>
            <SiteAdminPage />
          </RequireAuth>
        }
      />

      {/* Platform-admin-only site-wide attendees list. Defined before
          the :orgSlug catch-all so "attendees" isn't treated as a slug. */}
      <Route
        path="/admin/attendees"
        element={
          <RequireAuth>
            <SiteAttendeesPage />
          </RequireAuth>
        }
      />

      {/* Platform-admin-only: accounts that logged in but never registered.
          Before the :orgSlug catch-all so "unregistered" isn't a slug. */}
      <Route
        path="/admin/unregistered"
        element={
          <RequireAuth>
            <SiteUnregisteredPage />
          </RequireAuth>
        }
      />

      {/* Platform-admin-only "Merge accounts" wizard. Site-wide (not
          org-scoped). Defined before the :orgSlug catch-all so
          "merge-accounts" isn't treated as a slug. */}
      <Route
        path="/admin/merge-accounts"
        element={
          <RequireAuth>
            <RequirePlatformAdmin>
              <MergeAccountsPage />
            </RequirePlatformAdmin>
          </RequireAuth>
        }
      />

      {/* Platform-admin-only single-player detail / management page.
          Defined before the :orgSlug catch-all so "players" isn't
          treated as a slug. The page double-gates on usePlatformAdmin. */}
      <Route
        path="/admin/players/:playerId"
        element={
          <RequireAuth>
            <PlayerDetailPage />
          </RequireAuth>
        }
      />

      {/* /admin/:orgSlug/* → org-scoped admin section, layout w/ sidebar */}
      <Route
        path="/admin/:orgSlug"
        element={
          <RequireAuth>
            <AdminLayout />
          </RequireAuth>
        }
      >
        <Route index element={<Navigate to="tournaments" replace />} />
        <Route
          path="settings/users"
          element={<OrgUsersPage />}
        />
        <Route
          path="settings/stripe"
          element={<OrgStripeSettingsPage />}
        />
        <Route
          path="settings/danger"
          element={<OrgDangerZonePage />}
        />
        <Route
          path="tools/seed-event"
          element={
            <RequirePlatformAdmin>
              <SeedEventPage />
            </RequirePlatformAdmin>
          }
        />
        <Route
          path="tools/seed-scenarios"
          element={
            <RequirePlatformAdmin>
              <SeedScenariosPage />
            </RequirePlatformAdmin>
          }
        />
        <Route
          path="tools/test-players"
          element={
            <RequirePlatformAdmin>
              <TestPlayersPage />
            </RequirePlatformAdmin>
          }
        />
        <Route path="locations" element={<LocationsPage />} />
        <Route path="contacts" element={<OrgContactsPage />} />
        <Route path="email" element={<EmailPage />} />
        {/* Back-compat: the old Email-history URL now lives under the Email page. */}
        <Route path="contacts/emails" element={<EmailHistoryRedirect />} />
        <Route path="tournaments" element={<TournamentsListPage />} />
        <Route
          path="tournaments/new"
          element={<OwnersAndAdmins><TournamentWizardPage /></OwnersAndAdmins>}
        />
        <Route
          path="tournaments/new/:stepId"
          element={<OwnersAndAdmins><TournamentWizardPage /></OwnersAndAdmins>}
        />
        {/* Every page of one tournament sits under one header (#1396). */}
        <Route path="tournaments/:tournamentSlug" element={<TournamentLayout />}>
          <Route
            index
            element={<TournamentDetailPage />}
          />
          <Route
            path="edit"
            element={<OwnersAndAdmins><TournamentFormPage mode="edit" /></OwnersAndAdmins>}
          />
          <Route
            path="wizard"
            element={<OwnersAndAdmins><TournamentWizardPage /></OwnersAndAdmins>}
          />
          <Route
            path="wizard/:stepId"
            element={<OwnersAndAdmins><TournamentWizardPage /></OwnersAndAdmins>}
          />
          <Route
            path="courts"
            element={<OwnersAndAdmins><TournamentCourtManagerPage /></OwnersAndAdmins>}
          />
          <Route
            path="attendees"
            element={<AttendeesPage />}
          />
          <Route
            path="import-pb"
            element={<PbImportPage />}
          />
          <Route
            path="contacts"
            element={<TournamentContactsPage />}
          />
          <Route
            path="coupons"
            element={<TournamentCouponsPage />}
          />
          <Route
            path="share"
            element={<ShareLinksPage />}
          />
          <Route
            path="donations"
            element={<TournamentDonationsPage />}
          />
          <Route
            path="change-requests"
            element={<ChangeRequestsPage />}
          />
          <Route
            path="schedule"
            element={<SchedulePage />}
          />
          <Route
            path="checkin"
            element={<CheckInPage />}
          />
          <Route
            path="briefing"
            element={<TournamentBriefingPage />}
          />
          <Route
            path="registration-status"
            element={<RegistrationStatusPage />}
          />
          <Route
            path="summary"
            element={<TournamentSummaryPage />}
          />
          <Route
            path="waitlist"
            element={<TournamentWaitlistPage />}
          />
          <Route
            path="offline-field"
            element={<OfflineFieldPage />}
          />
          <Route
            path="events/merge"
            element={<OwnersAndAdmins><MergeEventsPage /></OwnersAndAdmins>}
          />
          <Route
            path="events/edit"
            element={<OwnersAndAdmins><BulkEventsEditPage /></OwnersAndAdmins>}
          />
          <Route
            path="events/new"
            element={<OwnersAndAdmins><EventFormPage mode="create" /></OwnersAndAdmins>}
          />
          <Route
            path="events/:eventId"
            element={<EventConsolePage />}
          />
          <Route
            path="events/:eventId/edit"
            element={<OwnersAndAdmins><EventFormPage mode="edit" /></OwnersAndAdmins>}
          />
          <Route
            path="events/:eventId/courts"
            element={<OwnersAndAdmins><CourtManagerPage /></OwnersAndAdmins>}
          />
          <Route
            path="events/:eventId/scorecards"
            element={<ScorecardsPage />}
          />
          <Route
            path="events/:eventId/pool-sheets"
            element={<PoolSheetsPage />}
          />
          <Route
            path="events/:eventId/pair-teams"
            element={<PairingBoardPage />}
          />
        </Route>
      </Route>

        <Route path="/estimate" element={<EstimatePage />} />
        <Route path="/organizers" element={<OrganizersPage />} />
        <Route path="/getting-started" element={<GettingStartedPage />} />
        <Route path="/privacy" element={<PrivacyPage />} />
        <Route path="/terms" element={<TermsPage />} />
        {/* Customer quote view — public, token-gated, no auth required */}
        <Route path="/q/:token" element={<CustomerQuotePage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      {/* Persistent pending-payments bar — sticky at the bottom of
          every page when the signed-in user has pending_payment
          registrations anywhere. Hides itself otherwise (and on
          the checkout page where its CTA would be redundant). */}
      {!tv && <PendingPaymentsBar />}
      {/* Global feedback launcher — fixed bottom-right corner,
          present on every page. Opens a form that files a GitHub
          issue with the user's context (page, identity, message). */}
      {!tv && <FeedbackWidget />}
      {!tv && <LateResults />}
      {/* Analytics: GA4 page_view on every route change + the cookie
          consent banner that gates it (#407). */}
      <RouteTracker />
      {!tv && <ConsentBanner />}
    </PendingPaymentsProvider>
    </PartnerInvitesProvider>
    </OrgNavProvider>
    </CustomDomainProvider>
  );
}
