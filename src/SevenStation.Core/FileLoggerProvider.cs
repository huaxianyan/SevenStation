using Microsoft.Extensions.Logging;
using FileLog = SevenStation.Shared.Log;

namespace SevenStation.Core;

/// <summary>
/// Write framework logs (Kestrel, middleware, exceptions) into the same file. This Core is a background service; when something goes wrong nobody is watching a Control window.
/// </summary>
public sealed class FileLoggerProvider : ILoggerProvider
{
    public ILogger CreateLogger(string categoryName) => new FileLogger(categoryName);

    public void Dispose()
    {
    }

    private sealed class FileLogger : ILogger
    {
        private readonly string _category;

        public FileLogger(string category)
        {
            _category = category;
        }

        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => logLevel >= LogLevel.Warning;

        public void Log<TState>(
            LogLevel logLevel,
            EventId eventId,
            TState state,
            Exception? exception,
            Func<TState, Exception?, string> formatter)
        {
            if (!IsEnabled(logLevel))
            {
                return;
            }

            FileLog.Write($"[{logLevel}] {_category}: {formatter(state, exception)}", exception);
        }
    }
}
