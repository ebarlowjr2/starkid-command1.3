import React, { useEffect, useRef, useState } from 'react'
import { NavigationContainer, getFocusedRouteNameFromRoute, createNavigationContainerRef } from '@react-navigation/native'
import { Linking } from 'react-native'
import { createNativeStackNavigator } from '@react-navigation/native-stack'
import { configureCore, configureStorage, ROUTE_MANIFEST, getSession, onAuthChange, completeAuthRedirect } from '@starkid/core'
import { storageAdapter } from './src/platform/storage.native'
import Constants from 'expo-constants'
import * as Sentry from '@sentry/react-native'

import LaunchesScreen from './src/screens/LaunchesScreen'
import LaunchDetailScreen from './src/screens/LaunchDetailScreen'
import { startLaunchNotifications } from './src/platform/launchNotifications.native'
import SkyEventsScreen from './src/screens/SkyEventsScreen'
import CometsScreen from './src/screens/CometsScreen'
import SolarMapScreen from './src/screens/SolarMapScreen'
import StreamsScreen from './src/screens/StreamsScreen'
import MissionBriefingScreen from './src/screens/MissionBriefingScreen'
import LearningHubScreen from './src/modules/learning/LearningHubScreen'
import StemActivitiesScreen from './src/modules/learning/StemActivitiesScreen'
import StemActivityDetailScreen from './src/modules/learning/StemActivityDetailScreen'
import StemProgressScreen from './src/modules/learning/StemProgressScreen'
import CyberLabScreen from './src/modules/learning/CyberLabScreen'
import LearningPreviewScreen from './src/modules/learning/LearningPreviewScreen'
import LessonPlayerScreen from './src/features/learning/screens/LessonPlayerScreen'
import PlanetsScreen from './src/screens/PlanetsScreen'
import BeyondSolarSystemScreen from './src/screens/BeyondSolarSystemScreen'
import MissionAlertsScreen from './src/screens/MissionAlertsScreen'
import RocketsScreen from './src/screens/RocketsScreen'
import RocketDetailScreen from './src/screens/RocketDetailScreen'
import SpacecraftHubScreen from './src/screens/SpacecraftHubScreen'
import SpacecraftDetailScreen from './src/screens/SpacecraftDetailScreen'
import SketchbookHubScreen from './src/screens/SketchbookHubScreen'
import SketchbookDetailScreen from './src/screens/SketchbookDetailScreen'
import PlanetDetailScreen from './src/screens/PlanetDetailScreen'
import UpdatesHubScreen from './src/screens/UpdatesHubScreen'
import UpdatesNewsScreen from './src/screens/UpdatesNewsScreen'
import UpdatesBlogScreen from './src/screens/UpdatesBlogScreen'
import UpdatesOfficialScreen from './src/screens/UpdatesOfficialScreen'
import UpdatesLiveScreen from './src/screens/UpdatesLiveScreen'
import UpdatesXScreen from './src/screens/UpdatesXScreen'
import ArtemisScreen from './src/screens/ArtemisScreen'
import AppTabs from './src/navigation/AppTabs'
import TypographyPreviewScreen from './src/screens/TypographyPreviewScreen'
import OnboardingScreen from './src/screens/OnboardingScreen'
import { getItem, setItem } from '@starkid/core'

const Stack = createNativeStackNavigator()
const navigationRef = createNavigationContainerRef<any>()

const appExtra = Constants?.expoConfig?.extra || Constants?.manifest?.extra || {}

function tabTitleForRoute(routeName: string) {
  switch (routeName) {
    case ROUTE_MANIFEST.HOME:
      return 'Home'
    case ROUTE_MANIFEST.EXPLORE:
      return 'Exp'
    case ROUTE_MANIFEST.COMMAND_CENTER:
      return 'Comm'
    case ROUTE_MANIFEST.COMET:
      return 'C.O.M.E.T.'
    case ROUTE_MANIFEST.LUNAR_EVENTS:
      return 'Missions'
    case ROUTE_MANIFEST.LEARNING:
      return 'Learn'
    case ROUTE_MANIFEST.PROFILE:
      return 'Profile'
    default:
      return 'Home'
  }
}

Sentry.init({
  dsn: process.env.EXPO_PUBLIC_SENTRY_DSN || appExtra.sentryDsn,
  debug: __DEV__,
  // Keep sampling conservative for launch; tune later.
  tracesSampleRate: __DEV__ ? 1.0 : 0.2,
  // Needed so Sentry registers the AppRegistry integration used by the RN profiler.
  // Without this, Sentry can warn: "AppRegistryIntegration.onRunApplication not found".
  enableAutoPerformanceTracing: true,
  // We don't ship `expo-updates` in this app right now. Sentry's default Expo
  // integration attempts to require it, which can crash production bundles
  // (Metro ends up requiring an `undefined` module id). We'll re-enable when
  // we intentionally adopt `expo-updates`.
  integrations: (integrations) => integrations.filter((i) => i?.name !== 'ExpoUpdatesListener'),
})

configureCore({
  nasaApiKey: process.env.EXPO_PUBLIC_NASA_API_KEY || appExtra.nasaApiKey,
  supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL || appExtra.supabaseUrl,
  supabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || appExtra.supabaseAnonKey,
  supabaseAuthStorage: storageAdapter,
  apiBase: process.env.EXPO_PUBLIC_API_BASE || appExtra.apiBase,
  launchAlertsEnabled: process.env.EXPO_PUBLIC_ENABLE_LAUNCH_ALERTS === 'true' || appExtra.launchAlertsEnabled === true,
})

configureStorage(storageAdapter)

export default Sentry.wrap(function App() {
  const [fontsReady, setFontsReady] = useState(false)
  const [onboardingDone, setOnboardingDone] = useState<boolean | null>(null)
  const pendingLaunch = useRef<string | null>(null)
  const openPendingLaunch = () => {
    if (pendingLaunch.current && navigationRef.isReady()) {
      navigationRef.navigate('LaunchDetail', { launchId: pendingLaunch.current })
      pendingLaunch.current = null
    }
  }
  useEffect(() => startLaunchNotifications((id) => {
    pendingLaunch.current = id
    openPendingLaunch()
  }), [])

  useEffect(() => {
    let active = true
    async function loadFonts() {
      try {
        const fontModule = require('expo-font')
        let audiowide = null
        try {
          audiowide = require('@expo-google-fonts/audiowide')
        } catch (error) {
          audiowide = null
        }
        if (fontModule?.loadAsync) {
          await fontModule.loadAsync({
            ...(audiowide?.Audiowide_400Regular ? { Audiowide_400Regular: audiowide.Audiowide_400Regular } : {}),
          })
        }
      } catch (error) {
        // Fonts are optional; fall back to system font if not available.
      } finally {
        if (active) setFontsReady(true)
      }
    }
    loadFonts()
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    const handleAuthRedirect = async (url: string | null) => {
      if (!url?.startsWith('starkidcommand://auth/callback')) return
      try {
        await completeAuthRedirect(url)
      } catch (error) {
        Sentry.captureException(error)
      }
    }

    Linking.getInitialURL().then(handleAuthRedirect)
    const subscription = Linking.addEventListener('url', ({ url }) => handleAuthRedirect(url))
    return () => subscription.remove()
  }, [])

  useEffect(() => {
    let active = true
    async function initAuth() {
      await getSession()
    }
    initAuth()
    const unsubscribe = onAuthChange(() => {})
    return () => {
      active = false
      unsubscribe?.()
    }
  }, [])

  useEffect(() => {
    let active = true
    async function loadOnboarding() {
      try {
        const value = await getItem('starkid:onboardingComplete')
        if (active) setOnboardingDone(value === 'true')
      } catch (e) {
        if (active) setOnboardingDone(false)
      }
    }
    loadOnboarding()
    return () => {
      active = false
    }
  }, [])

  if (!fontsReady) {
    return null
  }

  if (onboardingDone === null) {
    return null
  }

  if (!onboardingDone) {
    return (
      <OnboardingScreen
        onDone={async () => {
          await setItem('starkid:onboardingComplete', 'true')
          setOnboardingDone(true)
        }}
      />
    )
  }

  return (
    <NavigationContainer ref={navigationRef} onReady={openPendingLaunch}>
      <Stack.Navigator
        screenOptions={{
          headerStyle: { backgroundColor: '#0b0f1a' },
          headerTintColor: '#f9fafb',
          contentStyle: { backgroundColor: '#0b0f1a' },
        }}
      >
        <Stack.Screen
          name="AppTabs"
          component={AppTabs}
          options={({ route }) => {
            const focused = getFocusedRouteNameFromRoute(route) || ROUTE_MANIFEST.HOME
            // Even though the header is hidden, this title is used as the iOS back label
            // for stack screens pushed on top of the tab navigator.
            return { headerShown: false, title: tabTitleForRoute(focused) }
          }}
        />
        <Stack.Screen name={ROUTE_MANIFEST.LAUNCHES} component={LaunchesScreen} />
        <Stack.Screen name="LaunchDetail" component={LaunchDetailScreen} options={{ title: 'Launch Briefing' }} />
        <Stack.Screen name={ROUTE_MANIFEST.SKY_EVENTS} component={SkyEventsScreen} />
        <Stack.Screen name={ROUTE_MANIFEST.COMETS} component={CometsScreen} />
        <Stack.Screen name={ROUTE_MANIFEST.SOLAR_MAP} component={SolarMapScreen} />
        <Stack.Screen name={ROUTE_MANIFEST.STREAMS} component={StreamsScreen} />
        <Stack.Screen name={ROUTE_MANIFEST.LEARNING} component={LearningHubScreen} />
        <Stack.Screen name={ROUTE_MANIFEST.LEARNING_STEM} component={StemActivitiesScreen} />
        <Stack.Screen name="LessonPlayer" component={LessonPlayerScreen} />
        <Stack.Screen name={ROUTE_MANIFEST.LEARNING_CYBERLAB} component={CyberLabScreen} />
        <Stack.Screen name={ROUTE_MANIFEST.STEM_ACTIVITY_DETAIL} component={StemActivityDetailScreen} />
        <Stack.Screen name={ROUTE_MANIFEST.STEM_PROGRESS} component={StemProgressScreen} />
        <Stack.Screen name={ROUTE_MANIFEST.PLANETS} component={PlanetsScreen} />
        <Stack.Screen name={ROUTE_MANIFEST.PLANET_DETAIL} component={PlanetDetailScreen} />
        <Stack.Screen name={ROUTE_MANIFEST.BEYOND} component={BeyondSolarSystemScreen} />
        <Stack.Screen name={ROUTE_MANIFEST.MISSION_ALERTS} component={MissionAlertsScreen} />
        <Stack.Screen name={ROUTE_MANIFEST.ROCKETS} component={RocketsScreen} />
        <Stack.Screen name={ROUTE_MANIFEST.ROCKET_DETAIL} component={RocketDetailScreen} />
        <Stack.Screen name={ROUTE_MANIFEST.SPACECRAFT_HUB} component={SpacecraftHubScreen} />
        <Stack.Screen name={ROUTE_MANIFEST.SPACECRAFT_DETAIL} component={SpacecraftDetailScreen} />
        <Stack.Screen name={ROUTE_MANIFEST.SKETCHBOOK} component={SketchbookHubScreen} />
        <Stack.Screen name={ROUTE_MANIFEST.SKETCHBOOK_DETAIL} component={SketchbookDetailScreen} />
        <Stack.Screen name={ROUTE_MANIFEST.UPDATES_HUB} component={UpdatesHubScreen} />
        <Stack.Screen name={ROUTE_MANIFEST.UPDATES_NEWS} component={UpdatesNewsScreen} />
        <Stack.Screen name={ROUTE_MANIFEST.UPDATES_BLOG} component={UpdatesBlogScreen} />
        <Stack.Screen name={ROUTE_MANIFEST.UPDATES_OFFICIAL} component={UpdatesOfficialScreen} />
        <Stack.Screen name={ROUTE_MANIFEST.UPDATES_LIVE} component={UpdatesLiveScreen} />
        <Stack.Screen name={ROUTE_MANIFEST.UPDATES_X} component={UpdatesXScreen} />
        <Stack.Screen name={ROUTE_MANIFEST.ARTEMIS} component={ArtemisScreen} />
        <Stack.Screen name={ROUTE_MANIFEST.MISSIONS_BRIEFING} component={MissionBriefingScreen} />
        {__DEV__ ? (
          <>
            <Stack.Screen name="TypographyPreview" component={TypographyPreviewScreen} />
            <Stack.Screen name="LearningPreview" component={LearningPreviewScreen} />
          </>
        ) : null}
      </Stack.Navigator>
    </NavigationContainer>
  )
});
