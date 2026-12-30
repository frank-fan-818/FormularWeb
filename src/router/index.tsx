import { Suspense, lazy } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AuthProvider } from '@/components/auth/AuthProvider';
import { SiteAccess, MemberAccess } from '@/components/auth/AccessGate';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { routeModules } from './routeModules';
import { GUEST_ACCESS_KEY } from '@/utils/accessPolicy';
import { hasStoredAuthSession } from '@/utils/supabaseConfig';

// Fetch the first-visit UI alongside session discovery, not after its SDK.
// Storage presence only selects a preload; AuthProvider still decides access.
if (['/', '/login'].includes(window.location.pathname)) {
  try {
    const returningVisitor = sessionStorage.getItem(GUEST_ACCESS_KEY) === '1'
      || hasStoredAuthSession();
    if (window.location.pathname === '/login' || !returningVisitor) {
      void Promise.all([routeModules.authShell(), routeModules.login()]).catch(() => {
        // The normal route boundary handles errors when navigation occurs.
      });
    }
  } catch {
    // Disabled storage must not prevent normal session discovery or routing.
  }
}

const Home = lazy(routeModules.home);
const News = lazy(routeModules.news);
const PitStops = lazy(routeModules.pitStops);
const Layout = lazy(() => import('@/components/Layout'));
const Seasons = lazy(routeModules.seasons);
const Races = lazy(routeModules.races);
const RaceLayout = lazy(routeModules.raceLayout);
const RaceResults = lazy(routeModules.raceResults);
const RaceQualifying = lazy(routeModules.raceQualifying);
const RaceAnalysis = lazy(routeModules.raceAnalysis);
const RaceReplay = lazy(routeModules.raceReplay);
const RaceSprint = lazy(routeModules.raceSprint);
const RaceInfo = lazy(routeModules.raceInfo);
const Drivers = lazy(routeModules.drivers);
const DriverDetail = lazy(routeModules.driverDetail);
const Constructors = lazy(routeModules.constructors);
const ConstructorDetail = lazy(routeModules.constructorDetail);
const ConstructorHistoryDetail = lazy(routeModules.constructorHistoryDetail);
const Circuits = lazy(routeModules.circuits);
const CircuitDetail = lazy(routeModules.circuitDetail);
const Settings = lazy(routeModules.settings);
const AuthShell = lazy(routeModules.authShell);
const Login = lazy(routeModules.login);
const Register = lazy(routeModules.register);
const ForgotPassword = lazy(routeModules.forgotPassword);
const ResetPassword = lazy(routeModules.resetPassword);
const Privacy = lazy(routeModules.privacy);
const NotFound = lazy(routeModules.notFound);

function withSuspense(element: JSX.Element) {
  return (
    <Suspense
      fallback={(
        <div className="route-loading-surface">
          <div className="route-loading-signal" role="status" aria-live="polite">
            <span className="loading-indicator" aria-hidden="true" />
            <strong>正在加载页面</strong>
          </div>
        </div>
      )}
    >
      {element}
    </Suspense>
  );
}

function RaceIndexRedirect() {
  const { search } = useLocation();
  return <Navigate to={{ pathname: 'results', search }} replace />;
}

const AppRoutes = () => (
  <AuthProvider>
  <Routes>
    <Route element={withSuspense(<ErrorBoundary><AuthShell /></ErrorBoundary>)}>
      <Route path="login" element={withSuspense(<Login />)} />
      <Route path="register" element={withSuspense(<Register />)} />
      <Route path="forgot-password" element={withSuspense(<ForgotPassword />)} />
      <Route path="reset-password" element={withSuspense(<ResetPassword />)} />
    </Route>
    <Route path="privacy" element={withSuspense(<main><Privacy /></main>)} />
    <Route element={<SiteAccess />}>
    <Route path="/" element={withSuspense(<ErrorBoundary><Layout /></ErrorBoundary>)}>
      <Route index element={withSuspense(<Home />)} />
      <Route path="news" element={withSuspense(<News />)} />
      <Route path="pit-stops" element={withSuspense(<PitStops />)} />
      <Route path="seasons" element={withSuspense(<Seasons />)} />
      <Route path="races" element={withSuspense(<Races />)} />
      <Route path="races/:round" element={withSuspense(<RaceLayout />)}>
        <Route index element={<RaceIndexRedirect />} />
        <Route path="results" element={withSuspense(<RaceResults />)} />
        <Route path="qualifying" element={withSuspense(<RaceQualifying />)} />
        <Route
          path="race"
          element={withSuspense(
            <ErrorBoundary>
              <MemberAccess feature="圈速、遥测与策略分析"><RaceAnalysis /></MemberAccess>
            </ErrorBoundary>,
          )}
        />
        <Route
          path="replay"
          element={withSuspense(
            <ErrorBoundary>
              <MemberAccess feature="比赛回放"><RaceReplay /></MemberAccess>
            </ErrorBoundary>,
          )}
        />
        <Route path="sprint" element={withSuspense(<RaceSprint />)} />
        <Route path="info" element={withSuspense(<RaceInfo />)} />
      </Route>
      <Route path="drivers" element={withSuspense(<Drivers />)} />
      <Route path="drivers/:driverId" element={withSuspense(<DriverDetail />)} />
      <Route path="history/drivers/:driverId" element={withSuspense(<DriverDetail />)} />
      <Route path="constructors" element={withSuspense(<Constructors />)} />
      <Route path="constructors/:constructorId" element={withSuspense(<ConstructorDetail />)} />
      <Route path="history/constructors/:constructorId" element={withSuspense(<ConstructorHistoryDetail />)} />
      <Route path="circuits" element={withSuspense(<Circuits />)} />
      <Route path="circuits/:circuitId" element={withSuspense(<CircuitDetail />)} />
      <Route path="settings" element={withSuspense(<Settings />)} />
      <Route path="*" element={withSuspense(<NotFound />)} />
    </Route>
    </Route>
  </Routes>
  </AuthProvider>
);

export default AppRoutes;
