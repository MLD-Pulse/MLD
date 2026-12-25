@echo off
rem Load local settings (e.g. DATABASE_URL) from .env if present. .env is git-ignored.
if exist ".env" (
    for /f "usebackq eol=# tokens=1,* delims==" %%A in (".env") do set "%%A=%%B"
    echo Loaded settings from .env
) else (
    echo No .env found - backend will use in-memory demo storage.
)
echo Cleaning old class files...
del /s /q *.class >nul 2>&1
echo Compiling...
javac -d build -cp "lib/*" src/main/Main.java src/api/*.java src/report/*.java src/service/*.java src/database/*.java

echo Starting React Frontend Server (Vite)...
start "MLD React Frontend" cmd /c "cd frontend && npm run dev"

echo Starting Backend API Server on Port 3001...
java -cp "lib/*;build" main.Main
pause
