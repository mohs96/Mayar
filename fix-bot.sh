#!/bin/bash
sed -i 's/import { Users, KeyRound, BookOpen, Database, BarChart3, Settings, ShieldAlert, LogOut, CheckSquare, Activity, Bell, Calendar as CalendarIcon } from .lucide-react.;/import { Users, KeyRound, BookOpen, Database, BarChart3, Settings, ShieldAlert, LogOut, CheckSquare, Activity, Bell, Calendar as CalendarIcon, Bot } from "lucide-react";/g' src/layouts/AdminLayout.tsx
