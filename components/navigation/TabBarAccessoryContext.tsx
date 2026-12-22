import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';

interface TabBarAccessoryContextValue {
  accessory: React.ReactNode | null;
  accessoryHeight: number;
  tabBarHidden: boolean;
  setAccessory: (_node: React.ReactNode | null, _height?: number) => void;
  setTabBarHidden: (_hidden: boolean) => void;
}

const TabBarAccessoryContext = createContext<TabBarAccessoryContextValue | null>(null);

export const TabBarAccessoryProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [accessory, setAccessoryNode] = useState<React.ReactNode | null>(null);
  const [accessoryHeight, setAccessoryHeight] = useState(0);
  const [tabBarHidden, setTabBarHidden] = useState(false);

  const setAccessory = useCallback((node: React.ReactNode | null, height = 0) => {
    setAccessoryNode(node);
    setAccessoryHeight(node ? Math.max(0, height) : 0);
  }, []);

  const value = useMemo(
    () => ({
      accessory,
      accessoryHeight,
      tabBarHidden,
      setAccessory,
      setTabBarHidden,
    }),
    [accessory, accessoryHeight, tabBarHidden, setAccessory]
  );

  return (
    <TabBarAccessoryContext.Provider value={value}>
      {children}
    </TabBarAccessoryContext.Provider>
  );
};

export function useOptionalTabBarAccessory(): TabBarAccessoryContextValue | null {
  return useContext(TabBarAccessoryContext);
}
