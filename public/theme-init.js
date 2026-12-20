(function () {
    try {
        var savedTheme = localStorage.getItem('dbf-editor-theme') || 'light';
        var theme = savedTheme === 'dark' ? 'dark' : 'light';
        document.documentElement.dataset.theme = theme;
        var meta = document.getElementById('themeColorMeta');
        if (meta) {
            meta.setAttribute('content', theme === 'dark' ? '#111827' : '#ffffff');
        }
    } catch (e) {
        document.documentElement.dataset.theme = 'light';
    }
})();
