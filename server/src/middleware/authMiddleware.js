const jwt = require('jsonwebtoken');

const authMiddleware = (roles = []) => {
    return (req, res, next) => {
        try {
            const authHeader = req.headers.authorization;
            if (!authHeader || !authHeader.startsWith('Bearer ')) {
                return res.status(401).json({ error: 'No token provided' });
            }

            const token = authHeader.split(' ')[1];
            const decoded = jwt.verify(token, process.env.JWT_SECRET || 'fallback_secret_key');
            req.user = decoded;

            if (roles.length > 0 && !roles.includes(decoded.role)) {
                return res.status(403).json({ error: 'Access denied: insufficient permissions' });
            }

            // Multi-tenant: SUPERADMIN operates across organizations; every other user is
            // bound to their token's organization. If a tenant was resolved from the
            // subdomain, it must match the token to prevent cross-tenant access.
            if (decoded.role !== 'SUPERADMIN') {
                if (req.organizationId && decoded.organization_id &&
                    req.organizationId !== decoded.organization_id) {
                    return res.status(403).json({ error: 'Token no corresponde a esta organización' });
                }
                // Block users whose organization has been suspended (SUPERADMIN bypasses).
                if (req.tenant && req.tenant.is_active === false) {
                    return res.status(403).json({ error: 'Esta organización está suspendida' });
                }
                // Bind the request to the user's organization as the source of truth.
                if (decoded.organization_id) {
                    req.organizationId = decoded.organization_id;
                }
            }

            next();
        } catch (err) {
            return res.status(401).json({ error: 'Invalid token' });
        }
    };
};

module.exports = authMiddleware;
